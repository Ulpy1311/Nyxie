<#
.SYNOPSIS
Builds and packages the portable Windows x64 release (nyxie.exe and nyxie-launcher.exe)
with bundled verified runtime DLLs and upstream licenses/notices under bin\ and D3D12\.
.DESCRIPTION
Both programs are built from the current checkout with a fresh build ID (commit + time) that is
compiled into them (apps/larp/build.rs, launcher/src-tauri/build.rs). Before and after zipping,
the script checks that both executables carry that ID, so an executable left over from an
earlier build or another target folder can never be packaged (v0.4.14 shipped a stale
nyxie.exe that way). It also refuses a checkout with uncommitted changes, versions that
disagree across root/launcher manifests and CHANGELOG.md, and missing or unverified runtimes.
.PARAMETER TargetDir
Cargo output directory. Defaults to CARGO_TARGET_DIR, then the checkout's target directory.
The launcher is built into <TargetDir>\launcher.
.PARAMETER RuntimeDir
Directory containing verified runtime folders (D3D12\ and bin\). Defaults to NYXIE_RUNTIME_DIR,
then the repository root.
.PARAMETER DownloadRuntimes
Downloads and verifies any missing runtime files into RuntimeDir via scripts\get-runtimes.ps1
before packaging.
.PARAMETER SkipBuild
Packages existing builds. Both must carry a build ID of the current commit, from the same run
of this script.
.PARAMETER SkipInstaller
Builds only the portable package and removes any previous installer from dist.
.PARAMETER WithInstaller
Also builds the NSIS installer (Nyxie-Setup.exe). Nyxie ships portable-only by
default, so the installer is built only when this switch is passed (and
-SkipInstaller is not).
.PARAMETER AllowDirty
Packages a checkout with uncommitted changes, including untracked files (test builds only).
.EXAMPLE
.\scripts\build-release.ps1 -TargetDir C:\Users\Nyxie\nyxie-target
#>
[CmdletBinding()]
param(
    [string]$TargetDir = $env:CARGO_TARGET_DIR,
    [string]$RuntimeDir = $env:NYXIE_RUNTIME_DIR,
    [switch]$DownloadRuntimes,
    [switch]$SkipBuild,
    [switch]$SkipInstaller,
    [switch]$WithInstaller,
    [switch]$AllowDirty,
    [switch]$Help
)

$ErrorActionPreference = 'Stop'
if ($Help) {
    Get-Help $PSCommandPath -Detailed
    return
}

# PowerShell 7 binds a $null argument to an empty string, so SetEnvironmentVariable
# would leave a variable set to "" instead of removing it. Cargo rejects an empty
# CARGO_PROFILE_RELEASE_CODEGEN_UNITS, so remove the variable explicitly.
function Set-ProcessEnvironmentVariable([string]$Name, $Value) {
    if ($null -eq $Value) {
        Remove-Item -LiteralPath "Env:$Name" -ErrorAction SilentlyContinue
    } else {
        [Environment]::SetEnvironmentVariable($Name, [string]$Value, 'Process')
    }
}

function Find-Dxc {
    if ($env:DXC) {
        $command = Get-Command -Name $env:DXC -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $command) { throw "DXC points to '$env:DXC', which could not be found." }
        return $command.Source
    }

    $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    foreach ($root in @($kits, 'C:\VulkanSDK')) {
        $relativeDxc = if ($root -eq $kits) { 'x64\dxc.exe' } else { 'Bin\dxc.exe' }
        $versions = Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue |
            Where-Object Name -Match '^\d+\.\d+(\.\d+){0,2}$' |
            Sort-Object { [version]$_.Name } -Descending
        foreach ($version in $versions) {
            $candidate = Join-Path $version.FullName $relativeDxc
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
        }
    }

    $command = Get-Command -Name dxc.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($command) { return $command.Source }
    throw 'DXC could not be found. Install the Windows or Vulkan SDK, or set DXC to dxc.exe.'
}

function Find-Makensis {
    if ($env:MAKENSIS) {
        $command = Get-Command -Name $env:MAKENSIS -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $command) { throw "MAKENSIS points to '$env:MAKENSIS', which could not be found." }
        return $command.Source
    }
    $command = Get-Command -Name makensis.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($command) { return $command.Source }
    foreach ($candidate in @(
        (Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'),
        (Join-Path $env:ProgramFiles 'NSIS\makensis.exe')
    )) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { return $candidate }
    }
    throw 'NSIS makensis.exe could not be found. Install NSIS, set MAKENSIS, or pass -SkipInstaller.'
}

# The build IDs (`NYXIE-BUILD-ID:<commit12>-<yyyyMMddHHmmss>;`) found in an executable's bytes.
function Get-BuildIds([byte[]]$Bytes) {
    $text = [Text.Encoding]::GetEncoding(28591).GetString($Bytes)
    @([regex]::Matches($text, 'NYXIE-BUILD-ID:([0-9a-f]{12}-\d{14});') | ForEach-Object { $_.Groups[1].Value } |
        Select-Object -Unique)
}

# Throws unless the executable carries exactly the expected build ID.
function Assert-BuildId([string]$Name, [byte[]]$Bytes, [string]$Expected) {
    $ids = @(Get-BuildIds $Bytes)
    if ($ids.Count -ne 1 -or $ids[0] -ne $Expected) {
        $found = if ($ids.Count) { $ids -join ', ' } else { 'none (a build made outside this script)' }
        throw "$Name has build ID $found, expected $Expected. Refusing to package a stale or foreign build."
    }
}

# Read only the launcher's [package] or [[package]] table, never a dependency's version.
function Get-LauncherVersion([string]$Path) {
    $packages = @((Get-Content -LiteralPath $Path -Raw) -csplit '(?m)^(?=\[)' |
        Where-Object { $_ -cmatch '^(?:\[package\]|\[\[package\]\])\s' -and $_ -cmatch '(?m)^name\s*=\s*"larp-launcher"\s*$' })
    if ($packages.Count -ne 1 -or $packages[0] -cnotmatch '(?m)^version\s*=\s*"([^"]+)"\s*$') {
        throw "Expected one larp-launcher package with a version in '$Path'."
    }
    $Matches[1]
}

function Get-WorkspaceCargoVersion([string]$Path) {
    $sections = @((Get-Content -LiteralPath $Path -Raw) -csplit '(?m)^(?=\[)' |
        Where-Object { $_ -cmatch '^\[workspace\.package\]\s' })
    if ($sections.Count -ne 1 -or $sections[0] -cnotmatch '(?m)^version\s*=\s*"([^"]+)"\s*$') {
        throw "Expected one [workspace.package] table with a version in '$Path'."
    }
    $Matches[1]
}

function Get-WorkspaceLockVersion([string]$Path) {
    $packages = @((Get-Content -LiteralPath $Path -Raw) -csplit '(?m)^(?=\[)' |
        Where-Object {
            $_ -cmatch '^\[\[package\]\]\s' -and
            $_ -cmatch '(?m)^name\s*=\s*"(larp(?:-[^"]+)?)"\s*$' -and
            $_ -cnotmatch '(?m)^source\s*='
        })
    if ($packages.Count -eq 0) {
        throw "Expected at least one workspace larp package in '$Path'."
    }
    $versions = @(@(foreach ($pkg in $packages) {
        if ($pkg -cnotmatch '(?m)^version\s*=\s*"([^"]+)"\s*$') {
            throw "Expected a version for workspace package in '$Path'."
        }
        $Matches[1]
    }) | Select-Object -Unique)
    if ($versions.Count -ne 1) {
        throw "Workspace package versions disagree in '$Path': $($versions -join ', ')."
    }
    $versions[0]
}

# Runs a native command in a folder with extra environment variables, restoring them after.
function Invoke-Build([string]$Dir, [hashtable]$Env, [scriptblock]$Command) {
    $previous = @{}
    Push-Location -LiteralPath $Dir
    try {
        foreach ($name in $Env.Keys) {
            $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
            Set-ProcessEnvironmentVariable $name $Env[$name]
        }
        # cargo and pnpm report progress on stderr; with output redirected, Windows PowerShell
        # turns each line into an error record, so failure is judged by the exit code alone.
        $ErrorActionPreference = 'Continue'
        & $Command
        if ($LASTEXITCODE -ne 0) { throw "Build step in '$Dir' failed with exit code $LASTEXITCODE." }
    } finally {
        Pop-Location
        foreach ($name in $previous.Keys) {
            Set-ProcessEnvironmentVariable $name $previous[$name]
        }
    }
}

$repo = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
if (-not $TargetDir) { $TargetDir = Join-Path $repo 'target' }
$TargetDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($TargetDir)
if (-not $RuntimeDir) { $RuntimeDir = $repo }
$RuntimeDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($RuntimeDir)
$launcherTargetDir = Join-Path $TargetDir 'launcher'
$targetTriple = 'x86_64-pc-windows-msvc'
$launcherDir = Join-Path $repo 'launcher'

# The commit being released, and a clean checkout so the build matches it.
$commit = (& git -C $repo rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'Could not read the checkout commit.' }
if (-not $AllowDirty) {
    $status = & git -C $repo status --porcelain=v1 --untracked-files=all
    if ($LASTEXITCODE -ne 0) { throw 'Could not check the checkout for uncommitted changes.' }
    # Only the seven untracked local icon drafts are exempt. Tracked changes still count.
    $dirty = $status | Where-Object { $_ -cnotmatch '^\?\? launcher/src-tauri/icons/icon-[1-7]\.png$' }
    if ($dirty) {
        throw "The checkout has uncommitted changes:`n$($dirty -join "`n")`nCommit them or pass -AllowDirty."
    }
}

# One version everywhere: root workspace, launcher manifests, locks, and CHANGELOG.md.
$version = Get-LauncherVersion (Join-Path $launcherDir 'src-tauri\Cargo.toml')
$versions = [ordered]@{
    'Cargo.toml' = Get-WorkspaceCargoVersion (Join-Path $repo 'Cargo.toml')
    'Cargo.lock' = Get-WorkspaceLockVersion (Join-Path $repo 'Cargo.lock')
    'launcher/src-tauri/Cargo.toml' = $version
    'launcher/src-tauri/Cargo.lock' = Get-LauncherVersion (Join-Path $launcherDir 'src-tauri\Cargo.lock')
    'launcher/src-tauri/tauri.conf.json' = (Get-Content -Raw -LiteralPath (Join-Path $launcherDir 'src-tauri\tauri.conf.json') | ConvertFrom-Json).version
    'launcher/package.json' = (Get-Content -Raw -LiteralPath (Join-Path $launcherDir 'package.json') | ConvertFrom-Json).version
    'CHANGELOG.md' = ([regex]::Match((Get-Content -Raw -LiteralPath (Join-Path $repo 'CHANGELOG.md')), '(?m)^## (\d\S*)')).Groups[1].Value
}
$mismatches = @($versions.Values | Where-Object { $_ -isnot [string] -or $_ -cne $version })
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $mismatches.Count) {
    throw "Versions disagree: $(($versions.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', ')."
}

# Nyxie ships portable-only: the NSIS installer is opt-in via -WithInstaller.
$makensis = if (-not $SkipInstaller -and $WithInstaller) { Find-Makensis } else { $null }

# Verify and stage the bundled runtime DLLs + licenses before the long build (unless -DownloadRuntimes).
$getRuntimes = Join-Path $PSScriptRoot 'get-runtimes.ps1'
if (-not (Test-Path -LiteralPath $getRuntimes -PathType Leaf)) {
    throw "Missing runtime script '$getRuntimes'."
}
if ($DownloadRuntimes) {
    & $getRuntimes -Destination $RuntimeDir
}
& $getRuntimes -Destination $RuntimeDir -VerifyOnly

$runtimeManifest = @(& $getRuntimes -Manifest)
if ($runtimeManifest.Count -eq 0) {
    throw "Runtime manifest from '$getRuntimes' is empty."
}
$runtimeCopies = [ordered]@{}
$runtimeHashes = @{}
foreach ($component in $runtimeManifest) {
    $folderRel = $component.Folder.Replace('\', '/').Trim('/')
    foreach ($file in $component.Files) {
        $fileRel = $file.Name.Replace('\', '/').TrimStart('/')
        $entryRel = if ($folderRel) { "$folderRel/$fileRel" } else { $fileRel }
        if ($entryRel -notmatch '^[a-zA-Z0-9_./-]+$' -or $entryRel.Contains('..')) {
            throw "Unexpected runtime entry path: $entryRel"
        }
        if ($runtimeCopies.Contains($entryRel)) {
            throw "Duplicate runtime entry path: $entryRel"
        }
        $runtimeCopies[$entryRel] = Join-Path $RuntimeDir ($entryRel.Replace('/', '\'))
        $runtimeHashes[$entryRel] = $file.Sha256.ToLowerInvariant()
    }
}

$strippedJunk = New-Object System.Collections.Generic.List[string]
foreach ($topDirName in @('D3D12', 'bin')) {
    $topDir = Join-Path $RuntimeDir $topDirName
    if (Test-Path -LiteralPath $topDir -PathType Container) {
        foreach ($item in Get-ChildItem -LiteralPath $topDir -Recurse -File -Force) {
            $itemRel = $item.FullName.Substring($RuntimeDir.Length).TrimStart('\', '/').Replace('\', '/')
            if (-not $runtimeCopies.Contains($itemRel)) {
                $strippedJunk.Add($itemRel)
            }
        }
    }
}
if ($strippedJunk.Count -gt 0) {
    Write-Host ("Stripped {0} unneeded temp/pdb/extra file(s) from runtime staging: {1}" -f $strippedJunk.Count, (($strippedJunk | Select-Object -First 10) -join ', '))
}

$exe = Join-Path $TargetDir "$targetTriple\release\nyxie.exe"
$launcherExe = Join-Path $launcherTargetDir 'release\larp-launcher.exe'

if ($SkipBuild) {
    foreach ($path in @($exe, $launcherExe)) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Release executable missing at '$path'. Run the script without -SkipBuild first."
        }
    }
    $ids = @(Get-BuildIds ([IO.File]::ReadAllBytes($exe)))
    if ($ids.Count -ne 1 -or -not $ids[0].StartsWith($commit.Substring(0, 12) + '-')) {
        throw "'$exe' was not built by this script from commit $($commit.Substring(0, 12)). Run without -SkipBuild."
    }
    $buildId = $ids[0]
} else {
    $buildId = $commit.Substring(0, 12) + '-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')
    $dxc = Find-Dxc
    & $dxc -help | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "DXC failed to start at '$dxc'." }

    # pnpm builds the launcher's web UI: check for it (or corepack's) before the long fat-LTO
    # build rather than failing after it (#128).
    $pnpm = @(if (Get-Command pnpm -ErrorAction SilentlyContinue) {
        'pnpm'
    } elseif (Get-Command corepack -ErrorAction SilentlyContinue) {
        'corepack', 'pnpm'
    } else {
        throw "pnpm not found on PATH, and corepack is unavailable. Install pnpm or run 'corepack enable' before building a release."
    })
    $pnpmArgs = @($pnpm | Select-Object -Skip 1)
    # (judged by the exit code alone, as Invoke-Build does: corepack's pnpm writes a download
    # notice to stderr on first use)
    $preference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $pnpm[0] @pnpmArgs --version | Out-Null
    } finally {
        $ErrorActionPreference = $preference
    }
    if ($LASTEXITCODE -ne 0) { throw "pnpm failed to start ('$($pnpm -join ' ') --version')." }

    # Fail on dependency or UI errors before spending minutes linking the runtime.
    Invoke-Build $launcherDir @{ COREPACK_ENABLE_AUTO_PIN = '0' } { & $pnpm[0] @pnpmArgs install --frozen-lockfile }
    Invoke-Build $launcherDir @{ COREPACK_ENABLE_AUTO_PIN = '0' } { & $pnpm[0] @pnpmArgs run build }

    # nyxie.exe: fat LTO and one codegen unit, as the published builds are.
    Invoke-Build $repo @{
        DXC = $dxc
        RUSTFLAGS = '-C target-cpu=x86-64-v3'
        CARGO_ENCODED_RUSTFLAGS = $null
        CARGO_TARGET_DIR = $TargetDir
        CARGO_INCREMENTAL = '0'
        CARGO_PROFILE_RELEASE_LTO = 'fat'
        CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '1'
        NYXIE_BUILD_ID = $buildId
    } { cargo build --release --locked -p larp --target $targetTriple }

    # nyxie-launcher.exe: embed the web UI built above.
    Invoke-Build (Join-Path $launcherDir 'src-tauri') @{
        RUSTFLAGS = $null
        CARGO_ENCODED_RUSTFLAGS = $null
        CARGO_PROFILE_RELEASE_LTO = $null
        CARGO_PROFILE_RELEASE_CODEGEN_UNITS = $null
        CARGO_TARGET_DIR = $launcherTargetDir
        CARGO_INCREMENTAL = '0'
        NYXIE_BUILD_ID = $buildId
    } { cargo build --release --locked }
}

Assert-BuildId 'nyxie.exe' ([IO.File]::ReadAllBytes($exe)) $buildId
Assert-BuildId 'nyxie-launcher.exe' ([IO.File]::ReadAllBytes($launcherExe)) $buildId

# build.rs writes shader output below the checkout, independent of CARGO_TARGET_DIR.
$shaderSource = Join-Path $repo 'shaders\replace'
$shaderOutput = Join-Path $repo 'target\shader-replace'
# Exclude shaders listed in RETIRED (crates/larp-gpu/src/shader_replace.rs) so clean installs
# do not ship unused graphics-stage replacements or log "is retired" lines on boot (#227).
$shaderReplaceRs = Get-Content -Raw -LiteralPath (Join-Path $repo 'crates\larp-gpu\src\shader_replace.rs')
# Fail closed if the Rust format changes, even if some entries still look valid.
$retiredBlocks = [regex]::Matches(($shaderReplaceRs -replace '(?m)//.*$', ''),
    '(?ms)^[ \t]*const RETIRED:\s*&\[&str\]\s*=\s*&\[(.*?)\];')
if ($retiredBlocks.Count -ne 1) { throw 'Expected one RETIRED shader list in shader_replace.rs.' }
$retiredBlock = $retiredBlocks[0].Groups[1].Value.Trim() -replace ',$', ''
$retiredShaders = foreach ($entry in $retiredBlock.Split(',')) {
    if ($entry.Trim() -cnotmatch '^"([0-9a-f]{16}\.(?:compute|pixel|vertex|mesh))"$') {
        throw "Invalid or empty RETIRED shader entry in shader_replace.rs: '$entry'."
    }
    $Matches[1]
}
$latestInclude = Get-ChildItem -LiteralPath (Join-Path $repo 'shaders') -File -Recurse |
    Where-Object Extension -In '.hlsli', '.h' |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
$sources = @(Get-ChildItem -LiteralPath $shaderSource -File |
    Where-Object Extension -In '.hlsl', '.views', '.interface' |
    Where-Object {
        $stem = [IO.Path]::GetFileNameWithoutExtension($_.Name).ToLowerInvariant()
        $retiredShaders -notcontains $stem
    })
if (-not ($sources | Where-Object Extension -EQ '.hlsl')) { throw 'No replacement shader sources found.' }

$shaderFiles = foreach ($source in $sources) {
    $name = if ($source.Extension -eq '.hlsl') {
        [IO.Path]::ChangeExtension($source.Name, '.dxil')
    } else {
        $source.Name
    }
    $path = Join-Path $shaderOutput $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing shader output '$path'." }
    $output = Get-Item -LiteralPath $path
    if ($source.Extension -eq '.hlsl') {
        if ($output.Length -lt 32 -or $output.LastWriteTimeUtc -lt $source.LastWriteTimeUtc -or
            ($latestInclude -and $output.LastWriteTimeUtc -lt $latestInclude.LastWriteTimeUtc)) {
            throw "Shader output '$path' is incomplete or stale. Rebuild before packaging."
        }
    } elseif ((Get-FileHash -LiteralPath $path).Hash -ne (Get-FileHash -LiteralPath $source.FullName).Hash) {
        throw "Shader metadata '$path' differs from its source. Rebuild before packaging."
    }
    $output
}

$package = 'nyxie-win64'
$zipName = "$package.zip"
$setupName = 'Nyxie-Setup.exe'
$dist = Join-Path $repo 'dist'
$release = Join-Path $dist $package
$stage = Join-Path $dist ('.release-' + [guid]::NewGuid().ToString('N') + '.part')
$payload = Join-Path $stage $package
$backup = Join-Path $stage 'previous'

$rootFiles = @('nyxie.exe', 'nyxie-launcher.exe', 'LICENSE', 'README.md', 'CHANGELOG.md')
$subfolders = @{
    'scripts' = '^get-runtimes\.ps1$'
    'licenses' = '^(D3D12MA-(LICENSE|NOTICES)|VI-Ultrawide-CREDITS)\.txt$'
    'shader-replace' = '^[0-9a-f]{16}\.(compute|pixel|vertex|mesh)\.(dxil|views|interface)$'
}
$copies = [ordered]@{
    'LICENSE' = 'LICENSE'
    'README.md' = 'README.md'
    'CHANGELOG.md' = 'CHANGELOG.md'
    'scripts/get-runtimes.ps1' = 'scripts\get-runtimes.ps1'
    'licenses/D3D12MA-LICENSE.txt' = 'crates\larp-gpu\d3d12ma\LICENSE.txt'
    'licenses/D3D12MA-NOTICES.txt' = 'crates\larp-gpu\d3d12ma\NOTICES.txt'
    'licenses/VI-Ultrawide-CREDITS.txt' = 'crates\larp-ultrawide\CREDITS.txt'
}

# Build allowed runtime folder/file set so existing release validation accepts previously
# packaged D3D12/ and bin/ while still protecting any user configs, saves, or mods.
$allowedRuntimeDirs = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
foreach ($entryRel in $runtimeCopies.Keys) {
    $dir = Split-Path -Parent $entryRel.Replace('/', '\')
    while ($dir) {
        [void]$allowedRuntimeDirs.Add($dir.Replace('\', '/'))
        $dir = Split-Path -Parent $dir
    }
}

# A release folder where someone copied personal data, saves, configs, or extra mods is in use.
if (Test-Path -LiteralPath $release) {
    $existing = Get-Item -LiteralPath $release -Force
    if (-not $existing.PSIsContainer -or $existing.FullName -ne $release -or
        ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Expected a normal release folder at '$release'."
    }
    foreach ($item in Get-ChildItem -LiteralPath $release -Force) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Move '$($item.FullName)' out of the release folder before rebuilding."
        }
        if ($item.PSIsContainer -and ($item.Name -in @('D3D12', 'bin'))) {
            foreach ($sub in Get-ChildItem -LiteralPath $item.FullName -Recurse -Force) {
                if ($sub.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                    throw "Move '$($sub.FullName)' out of the release folder before rebuilding."
                }
                $rel = $sub.FullName.Substring($release.Length).TrimStart('\', '/').Replace('\', '/')
                if ($sub.PSIsContainer) {
                    if (-not $allowedRuntimeDirs.Contains($rel)) {
                        throw "Move '$($sub.FullName)' out of the release folder before rebuilding."
                    }
                } elseif (-not $runtimeCopies.Contains($rel)) {
                    throw "Move '$($sub.FullName)' out of the release folder before rebuilding."
                }
            }
            continue
        }
        if ($item.PSIsContainer -and $subfolders.ContainsKey($item.Name)) {
            foreach ($file in Get-ChildItem -LiteralPath $item.FullName -Force) {
                if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                    $file.Name -notmatch $subfolders[$item.Name]) {
                    throw "Move '$($file.FullName)' out of the release folder before rebuilding."
                }
            }
        } elseif ($item.PSIsContainer -or $item.Name -notin $rootFiles) {
            throw "Move '$($item.FullName)' out of the release folder before rebuilding."
        }
    }
}

try {
    New-Item -ItemType Directory -Path $payload -Force | Out-Null
    foreach ($folder in $subfolders.Keys) {
        New-Item -ItemType Directory -Path (Join-Path $payload $folder) | Out-Null
    }
    Copy-Item -LiteralPath $exe -Destination (Join-Path $payload 'nyxie.exe')
    Copy-Item -LiteralPath $launcherExe -Destination (Join-Path $payload 'nyxie-launcher.exe')
    foreach ($name in $copies.Keys) {
        Copy-Item -LiteralPath (Join-Path $repo $copies[$name]) -Destination (Join-Path $payload $name)
    }
    foreach ($shader in $shaderFiles) {
        Copy-Item -LiteralPath $shader.FullName -Destination (Join-Path $payload 'shader-replace')
    }
    foreach ($entryRel in $runtimeCopies.Keys) {
        $dest = Join-Path $payload ($entryRel.Replace('/', '\'))
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $dest))
        Copy-Item -LiteralPath $runtimeCopies[$entryRel] -Destination $dest
    }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $stage $zipName
    $entryNames = @('nyxie.exe', 'nyxie-launcher.exe') + @($copies.Keys) +
        @($shaderFiles | ForEach-Object { "shader-replace/$($_.Name)" }) +
        @($runtimeCopies.Keys)
    $archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($entryName in $entryNames) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive, (Join-Path $payload ($entryName.Replace('/', '\'))), $entryName, [IO.Compression.CompressionLevel]::Optimal)
        }
    } finally {
        $archive.Dispose()
    }

    # Check what was zipped, not only what was built: every file present, no junk, both programs this build,
    # and every bundled runtime entry matches its pinned SHA-256 digest.
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $entries = @{}
        foreach ($entry in $archive.Entries) { $entries[$entry.FullName] = $entry }
        $missing = @($entryNames | Where-Object { -not $entries.ContainsKey($_) })
        if ($missing) { throw "The zip is missing: $($missing -join ', ')." }
        $extra = @($entries.Keys | Where-Object { $entryNames -notcontains $_ })
        if ($extra) { throw "The zip contains unexpected entries: $($extra -join ', ')." }
        $junk = @($entries.Keys | Where-Object { $_ -match '\.(pdb|tmp|part|log|dmp|mdmp)$' })
        if ($junk) { throw "The zip contains disallowed temp/debug files: $($junk -join ', ')." }
        foreach ($name in @('nyxie.exe', 'nyxie-launcher.exe')) {
            $memory = New-Object IO.MemoryStream
            $stream = $entries[$name].Open()
            try { $stream.CopyTo($memory) } finally { $stream.Dispose() }
            Assert-BuildId "zipped $name" $memory.ToArray() $buildId
        }
        foreach ($entryRel in $runtimeCopies.Keys) {
            $stream = $entries[$entryRel].Open()
            try {
                $digest = ([BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant()
            } finally {
                $stream.Dispose()
            }
            if ($digest -ne $runtimeHashes[$entryRel]) {
                throw "Zipped runtime '$entryRel' has SHA-256 $digest, expected $($runtimeHashes[$entryRel])."
            }
        }
    } finally {
        $sha.Dispose()
        $archive.Dispose()
    }

    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
    $sumLines = New-Object System.Collections.Generic.List[string]
    $sumLines.Add("$hash  $zipName")

    $setup = $null
    if ($makensis) {
        $nsi = Join-Path $PSScriptRoot 'nyxie-setup.nsi'
        $icon = Join-Path $launcherDir 'src-tauri\icons\icon.ico'
        $setup = Join-Path $stage $setupName
        # Derive the uninstaller from the ZIP allowlist. User scripts and
        # custom replacements can share the same directories.
        $uninstallFiles = Join-Path $stage 'uninstall-files.nsh'
        $deletes = foreach ($entryName in $entryNames) {
            if ($entryName -notmatch '^[a-zA-Z0-9_./-]+$' -or $entryName.Contains('..')) {
                throw "Unexpected package name: $entryName"
            }
            'Delete "$INSTDIR\' + $entryName.Replace('/', '\') + '"'
        }
        Set-Content -LiteralPath $uninstallFiles -Value $deletes -Encoding ascii
        Invoke-Build $repo @{} {
            & $makensis /V2 "/DVERSION=$version" "/DPAYLOAD=$payload" "/DICON=$icon" "/DOUTFILE=$setup" "/DUNINSTALL_FILES=$uninstallFiles" $nsi
        }
        if (-not (Test-Path -LiteralPath $setup -PathType Leaf) -or (Get-Item -LiteralPath $setup).Length -lt 1MB) {
            throw "NSIS installer '$setup' is missing or unexpectedly small."
        }
        $setupHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash.ToLowerInvariant()
        $sumLines.Add("$setupHash  $setupName")
    }

    $sums = Join-Path $stage 'SHA256SUMS.txt'
    Set-Content -LiteralPath $sums -Value $sumLines -Encoding ascii

    if (Test-Path -LiteralPath $release) { [IO.Directory]::Move($release, $backup) }
    try {
        # A locked old installer must stop a portable-only release before the new
        # folder or zip appears. File.Delete is a no-op when no installer exists.
        # Nyxie builds no installer by default (-WithInstaller is opt-in), so
        # delete the stale setup exe whenever no installer was built here
        # (this covers upstream's -SkipInstaller case as well).
        if (-not $makensis) { [IO.File]::Delete((Join-Path $dist $setupName)) }
        [IO.Directory]::Move($payload, $release)
    } catch {
        if (Test-Path -LiteralPath $backup) { [IO.Directory]::Move($backup, $release) }
        throw
    }
    Move-Item -LiteralPath $zip -Destination (Join-Path $dist $zipName) -Force
    if ($setup) {
        Move-Item -LiteralPath $setup -Destination (Join-Path $dist $setupName) -Force
    }
    Move-Item -LiteralPath $sums -Destination (Join-Path $dist 'SHA256SUMS.txt') -Force
} finally {
    $preserveBackup = (Test-Path -LiteralPath $backup) -and -not (Test-Path -LiteralPath $release)
    if ($preserveBackup) {
        Write-Warning "The previous release folder is still at '$backup'."
    } elseif (Test-Path -LiteralPath $stage -PathType Container) {
        $resolvedStage = (Resolve-Path -LiteralPath $stage).ProviderPath
        if ($resolvedStage -eq $stage -and $resolvedStage.StartsWith("$dist\", [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $resolvedStage -Recurse -Force
        }
    }
}

$installerNote = if ($makensis) { ", $(Join-Path $dist $setupName)" } else { '' }
Write-Host "Wrote $(Join-Path $dist $zipName)$installerNote and SHA256SUMS.txt: v$version, build $buildId ($(@($shaderFiles).Count) shader files, $($runtimeCopies.Count) runtime files)."
