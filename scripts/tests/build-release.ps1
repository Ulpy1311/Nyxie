# Run with Windows PowerShell. Exercises the real packager and runtime manifest without Cargo, DXC or NSIS.
$ErrorActionPreference = 'Stop'
$temp = [IO.Path]::GetTempPath()
$fixture = Join-Path $temp ('nyxie-package-[local]-' + [guid]::NewGuid().ToString('N'))
$packager = Join-Path $fixture 'scripts\build-release.ps1'
$target = Join-Path $fixture 'target'

function Set-FixtureFile([string]$Name, [string]$Content) {
    $path = Join-Path $fixture $Name
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    [IO.File]::WriteAllText($path, $Content)
}

function Get-TextSha256([string]$Text) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
        ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

# No commits needed. Leave status to Git so the test exercises its real porcelain output.
function git {
    if ($args[2] -eq 'rev-parse') { return 'a' * 40 }
    & git.exe @args
}

function Assert-PackageFailure([string]$Pattern) {
    try {
        & $packager -TargetDir $target -SkipBuild -SkipInstaller
    } catch {
        if ($_.Exception.Message -notmatch $Pattern) { throw }
        return
    }
    throw "Expected packaging to fail with '$Pattern'."
}

try {
    # Verify the real get-runtimes.ps1 manifest & fail-closed -VerifyOnly contract.
    $realGetRuntimes = Join-Path $PSScriptRoot '..\get-runtimes.ps1'
    $realManifest = @(& $realGetRuntimes -Manifest)
    $expectedIds = @('D3D12', 'DLSS', 'DLSSRR', 'DLSSINT8', 'Streamline', 'MFG', 'FSR', 'XeSS', 'SDL3')
    if (Compare-Object $expectedIds @($realManifest | ForEach-Object Id)) {
        throw "Unexpected real runtime manifest ids: $($realManifest.Id -join ', ')"
    }
    $emptyRt = Join-Path $fixture 'empty-rt'
    Set-FixtureFile 'empty-rt\D3D12\D3D12Core.dll' 'corrupt'
    $verifyThrew = $false
    try {
        & $realGetRuntimes -Destination $emptyRt -VerifyOnly
    } catch {
        if ($_.Exception.Message -notmatch 'Runtime verification failed') { throw }
        $verifyThrew = $true
    }
    if (-not $verifyThrew) { throw 'Expected real get-runtimes.ps1 -VerifyOnly to fail on corrupt/missing files.' }
    Remove-Item -LiteralPath $emptyRt -Recurse -Force

    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $packager))
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\build-release.ps1') -Destination $packager
    foreach ($file in @('LICENSE', 'README.md', 'crates/larp-ultrawide/CREDITS.txt',
        'crates/larp-gpu/d3d12ma/LICENSE.txt', 'crates/larp-gpu/d3d12ma/NOTICES.txt')) {
        Set-FixtureFile $file 'fixture'
    }

    # Fixture runtime payloads across D3D12 and all 7 bin\ subdirectories, plus temp/pdb junk that must be stripped.
    $runtimeSpecs = @(
        @{ Id = 'D3D12'; Folder = 'D3D12'; Files = @('D3D12Core.dll', 'LICENSE.txt', 'LICENSE-CODE.txt') },
        @{ Id = 'DLSS'; Folder = 'bin\dlss'; Files = @('nvngx_dlss.dll', 'LICENSE.txt') },
        @{ Id = 'DLSSRR'; Folder = 'bin\dlss'; Files = @('nvngx_dlssd.dll') },
        @{ Id = 'DLSSINT8'; Folder = 'bin\dlss-int8'; Files = @('dlssg_sm86.dll', 'dlssg_sm86/backend/sm86_backend.dll', 'THIRD_PARTY_NOTICES.txt') },
        @{ Id = 'Streamline'; Folder = 'bin\streamline'; Files = @('sl.interposer.dll', 'license.txt') },
        @{ Id = 'MFG'; Folder = 'bin\mfg'; Files = @('MFGUnlocker.dll', 'LICENSE.txt', 'NOTICE.md') },
        @{ Id = 'FSR'; Folder = 'bin\fsr'; Files = @('amd_fidelityfx_loader_dx12.dll', 'LICENSE.md') },
        @{ Id = 'XeSS'; Folder = 'bin\xess'; Files = @('libxess.dll', 'libxess_fg.dll', 'LICENSE.txt') },
        @{ Id = 'SDL3'; Folder = 'bin\sdl'; Files = @('SDL3.dll', 'sdl3-license.txt') }
    )
    $expectedRuntimeEntries = New-Object System.Collections.Generic.List[string]
    $manifestCode = New-Object System.Text.StringBuilder
    [void]$manifestCode.AppendLine('param([string]$Destination = "", [switch]$VerifyOnly, [switch]$Manifest)')
    [void]$manifestCode.AppendLine('$ErrorActionPreference = "Stop"')
    [void]$manifestCode.AppendLine('if (-not $Destination) { $Destination = Join-Path $PSScriptRoot ".." }')
    [void]$manifestCode.AppendLine('$items = @(')
    foreach ($spec in $runtimeSpecs) {
        [void]$manifestCode.AppendLine("  [pscustomobject]@{ Id = '$($spec.Id)'; Label = '$($spec.Id)'; Folder = '$($spec.Folder)'; Signer = ''; Files = @(")
        $fileLines = @()
        foreach ($name in $spec.Files) {
            $relSlash = ($spec.Folder.Replace('\', '/') + '/' + $name).TrimStart('/')
            $content = "fixture-$relSlash"
            $sha = Get-TextSha256 $content
            Set-FixtureFile $relSlash $content
            $expectedRuntimeEntries.Add($relSlash)
            $fileLines += "    [pscustomobject]@{ Name = '$name'; Sha256 = '$sha'; Source = '$name'; Uri = ''; Signer = '' }"
        }
        [void]$manifestCode.AppendLine(($fileLines -join ",`n"))
        [void]$manifestCode.AppendLine('  ) }')
    }
    [void]$manifestCode.AppendLine(')')
    [void]$manifestCode.AppendLine('if ($Manifest) { $items; return }')
    [void]$manifestCode.AppendLine('if ($VerifyOnly) {')
    [void]$manifestCode.AppendLine('  foreach ($c in $items) { foreach ($f in $c.Files) {')
    [void]$manifestCode.AppendLine('    $p = Join-Path (Join-Path $Destination $c.Folder) $f.Name')
    [void]$manifestCode.AppendLine('    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "Runtime verification failed: missing $p" }')
    [void]$manifestCode.AppendLine('    $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLowerInvariant()')
    [void]$manifestCode.AppendLine('    if ($h -ne $f.Sha256) { throw "Runtime verification failed: SHA-256 mismatch for $p" }')
    [void]$manifestCode.AppendLine('  } }')
    [void]$manifestCode.AppendLine('}')
    Set-FixtureFile 'scripts/get-runtimes.ps1' $manifestCode.ToString()

    # Junk files inside runtime folders must be stripped from payload and ZIP.
    $junkFiles = @('D3D12/d3d12SDKLayers.pdb', 'bin/dlss/nvngx_dlss.pdb', 'bin/mfg/stage.tmp', 'bin/stray.part', 'bin/xess/debug.log')
    foreach ($j in $junkFiles) { Set-FixtureFile $j 'junk' }

    Set-FixtureFile 'Cargo.toml' "[workspace]`n[workspace.package]`nversion = `"1.2.3`""
    Set-FixtureFile 'Cargo.lock' "version = 4`n[[package]]`nname = `"larp`"`nversion = `"1.2.3`"`n[[package]]`nname = `"larp-gpu`"`nversion = `"1.2.3`""
    $package = 'name = "larp-launcher"' + "`n" + 'version = "1.2.3"'
    $lock = 'launcher/src-tauri/Cargo.lock'
    Set-FixtureFile 'launcher/src-tauri/Cargo.toml' "[package]`n$package"
    Set-FixtureFile $lock "version = 4`n[[package]]`n$package"
    Set-FixtureFile 'launcher/package.json' '{"version":"1.2.3"}'
    Set-FixtureFile 'launcher/src-tauri/tauri.conf.json' '{"version":"1.2.3"}'
    Set-FixtureFile 'CHANGELOG.md' "## Unreleased`n## 1.2.3 - Example"
    $rust = 'crates/larp-gpu/src/shader_replace.rs'
    $list = 'const RETIRED: &[&str] = &['
    Set-FixtureFile $rust ($list + " // ignored`n" + '"aaaaaaaaaaaaaaaa.pixel",];')
    foreach ($shader in 'aaaaaaaaaaaaaaaa.pixel', 'bbbbbbbbbbbbbbbb.compute') {
        Set-FixtureFile "shaders/replace/$shader.hlsl" 'fixture'
        Set-FixtureFile "target/shader-replace/$shader.dxil" ('0' * 32)
    }
    $id = 'NYXIE-BUILD-ID:aaaaaaaaaaaa-20260101000000;'
    Set-FixtureFile 'target/x86_64-pc-windows-msvc/release/nyxie.exe' $id
    Set-FixtureFile 'target/launcher/release/larp-launcher.exe' $id
    & git.exe init --quiet $fixture
    if ($LASTEXITCODE) { throw 'Fixture git init failed.' }
    # Ignore only the baseline files and outputs. New inputs must remain visible.
    $baseline = Get-ChildItem -LiteralPath $fixture -Recurse -File |
        ForEach-Object { $_.FullName.Substring($fixture.Length).Replace('\', '/') }
    Set-FixtureFile '.git/info/exclude' (($baseline + '/dist/') -join "`n")
    foreach ($i in 1..7) { Set-FixtureFile "launcher/src-tauri/icons/icon-$i.png" 'draft' }
    Set-FixtureFile 'dist/Nyxie-Setup.exe' 'old installer'
    Set-FixtureFile 'dist/nyxie-win64.zip' 'old zip'
    Set-FixtureFile 'dist/nyxie-win64/README.md' 'old folder'
    $setup = Join-Path $fixture 'dist\Nyxie-Setup.exe'
    $zip = Join-Path $fixture 'dist\nyxie-win64.zip'

    # Missing installer tool must be diagnosed before checking an absent binary.
    $oldNsis = $env:MAKENSIS
    try {
        $env:MAKENSIS = 'missing-' + [guid]::NewGuid().ToString('N') + '.exe'
        try {
            & $packager -TargetDir (Join-Path $fixture 'missing') -SkipBuild -WithInstaller
            throw 'Expected the installer preflight to fail.'
        } catch {
            if ($_.Exception.Message -notmatch 'MAKENSIS points to') { throw }
        }
    } finally {
        if ($null -eq $oldNsis) { Remove-Item -LiteralPath Env:MAKENSIS -ErrorAction SilentlyContinue }
        else { $env:MAKENSIS = $oldNsis }
    }

    $handle = [IO.File]::Open($setup, 'Open', 'Read', 'None')
    try { Assert-PackageFailure 'Nyxie-Setup\.exe' } finally { $handle.Dispose() }
    if ([IO.File]::ReadAllText($zip) -ne 'old zip') { throw 'Published zip with locked installer.' }
    if ([IO.File]::ReadAllText((Join-Path $fixture 'dist\nyxie-win64\README.md')) -ne 'old folder') {
        throw 'Did not restore the previous folder with locked installer.'
    }

    & {
        . $packager -TargetDir $target -SkipBuild -SkipInstaller
        $key = 'NYXIE_FIXTURE_' + [guid]::NewGuid().ToString('N')
        try {
            Invoke-Build $fixture @{ $key = '1' } {
                if ([Environment]::GetEnvironmentVariable($key) -ne '1') { throw 'Variable not set.' }
                $LASTEXITCODE = 0
            }
            if ($null -ne [Environment]::GetEnvironmentVariable($key)) { throw 'Absent variable became empty.' }
            [Environment]::SetEnvironmentVariable($key, 'prior')
            try {
                Invoke-Build $fixture @{ $key = $null } {
                    if ($null -ne [Environment]::GetEnvironmentVariable($key)) { throw 'Variable not removed.' }
                    throw 'Simulated command failure.'
                }
                throw 'Ignored command failure.'
            } catch {
                if ($_.Exception.Message -ne 'Simulated command failure.') { throw }
            }
            if ([Environment]::GetEnvironmentVariable($key) -ne 'prior') { throw 'Variable not restored.' }
        } finally {
            Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue
        }
    }
    if (Test-Path -LiteralPath $setup) { throw 'Stale installer survived.' }
    $sums = [IO.File]::ReadAllText((Join-Path $fixture 'dist\SHA256SUMS.txt')).Trim()
    if ($sums -ne "$((Get-FileHash -LiteralPath $zip).Hash)  nyxie-win64.zip") { throw 'Incorrect sums.' }
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $shaders = @($archive.Entries.FullName -like 'shader-replace/*')
        if ($shaders.Count -ne 1 -or $shaders[0] -ne 'shader-replace/bbbbbbbbbbbbbbbb.compute.dxil') {
            throw "Unexpected packaged shaders: $shaders"
        }
        $actualRuntimeEntries = @($archive.Entries.FullName | Where-Object { $_ -like 'D3D12/*' -or $_ -like 'bin/*' })
        if (Compare-Object @($expectedRuntimeEntries) $actualRuntimeEntries) {
            throw "Unexpected runtime entries in ZIP: $($actualRuntimeEntries -join ', ')"
        }
        foreach ($j in $junkFiles) {
            if ($archive.Entries.FullName -contains $j) { throw "Junk file leaked into ZIP: $j" }
        }
    } finally { $archive.Dispose() }
    foreach ($j in $junkFiles) {
        if (Test-Path -LiteralPath (Join-Path $fixture "dist/nyxie-win64/$j")) { throw "Junk file leaked into release folder: $j" }
    }

    # Re-running against an existing dist\nyxie-win64 containing bundled runtimes must pass,
    # while an unexpected extra file inside dist\nyxie-win64\bin must still be rejected.
    & $packager -TargetDir $target -SkipBuild -SkipInstaller
    Set-FixtureFile 'dist/nyxie-win64/bin/custom.dll' 'user mod'
    Assert-PackageFailure 'Move .*custom\.dll'
    Remove-Item -LiteralPath (Join-Path $fixture 'dist/nyxie-win64/bin/custom.dll')

    # Runtime SHA-256 tampering must fail closed.
    Set-FixtureFile 'D3D12/D3D12Core.dll' 'tampered'
    Assert-PackageFailure 'Runtime verification failed'
    Set-FixtureFile 'D3D12/D3D12Core.dll' 'fixture-D3D12/D3D12Core.dll'

    # Root and launcher version synchronization checks.
    Set-FixtureFile 'Cargo.toml' "[workspace]`n[workspace.package]`nversion = `"1.2.4`""
    Assert-PackageFailure 'Versions disagree: Cargo\.toml=1\.2\.4'
    Set-FixtureFile 'Cargo.toml' "[workspace]`n[workspace.package]`nversion = `"1.2.3`""
    Set-FixtureFile 'Cargo.lock' "version = 4`n[[package]]`nname = `"larp`"`nversion = `"1.2.3`"`n[[package]]`nname = `"larp-gpu`"`nversion = `"1.2.4`""
    Assert-PackageFailure 'Workspace package versions disagree'
    Set-FixtureFile 'Cargo.lock' "version = 4`n[[package]]`nname = `"larp`"`nversion = `"1.2.3`"`n[[package]]`nname = `"larp-gpu`"`nversion = `"1.2.3`""

    Set-FixtureFile $lock ("[[package]]`n$package" -replace '1\.2\.3', '1.2.4')
    Assert-PackageFailure 'Versions disagree: .*Cargo\.lock=1\.2\.4'
    Set-FixtureFile $lock ("[[package]]`n$package" -replace 'larp-launcher', 'other')
    Assert-PackageFailure 'Expected one larp-launcher package'
    Set-FixtureFile $lock "[[package]]`n$package"
    Set-FixtureFile 'launcher/package.json' '{}'
    Assert-PackageFailure 'Versions disagree'
    Set-FixtureFile 'launcher/package.json' '{"version":"1.2.3"}'
    foreach ($bad in 'missing', "$list];", ($list + '"aaaaaaaaaaaaaaaa.pixel", UNKNOWN];')) {
        Set-FixtureFile $rust $bad
        Assert-PackageFailure 'RETIRED'
    }
    Set-FixtureFile $rust ($list + '"aaaaaaaaaaaaaaaa.pixel"];')
    Set-FixtureFile 'launcher/src-tauri/icons/icon-8.png' 'unexpected'
    Assert-PackageFailure '\?\? launcher/src-tauri/icons/icon-8\.png'
    Remove-Item -LiteralPath (Join-Path $fixture 'launcher/src-tauri/icons/icon-8.png')
    Set-FixtureFile 'shaders/replace/local.hlsli' 'untracked'
    Assert-PackageFailure '\?\? shaders/replace/local\.hlsli'
    Set-FixtureFile 'target/shader-replace/bbbbbbbbbbbbbbbb.compute.dxil' ('1' * 32)
    & $packager -TargetDir $target -SkipBuild -SkipInstaller -AllowDirty
    Write-Host 'Release packaging checks passed.'
} finally {
    if ((Test-Path -LiteralPath $fixture) -and (Resolve-Path -LiteralPath $fixture).ProviderPath -eq $fixture -and
        $fixture.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}
