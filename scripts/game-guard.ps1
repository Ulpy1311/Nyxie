<#
.SYNOPSIS
Read-only manifest snapshot and integrity check for the GTA VI game directory.
Writes nothing inside the game directory; stores manifests in Report\.
.EXAMPLE
.\scripts\game-guard.ps1 -Snapshot
.\scripts\game-guard.ps1 -Compare
#>
[CmdletBinding()]
param(
    [string]$GameDir = 'C:\Games\Grand Theft Auto VI',
    [string]$ManifestPath = '',
    [switch]$Snapshot,
    [switch]$Compare
)

$ErrorActionPreference = 'Stop'

$explicitManifest = -not [string]::IsNullOrWhiteSpace($ManifestPath)
if (-not $explicitManifest) {
    $repoRoot = Split-Path -Parent $PSScriptRoot
    $workspaceRoot = Split-Path -Parent $repoRoot
    $reportDir = Join-Path $workspaceRoot 'Report'
    $ManifestPath = Join-Path $reportDir ("game-manifest-" + (Get-Date -Format 'yyyy-MM-dd') + ".json")
    if ($Compare -and -not $Snapshot -and -not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
        $latest = Get-ChildItem -LiteralPath $reportDir -Filter 'game-manifest-*.json' -File -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending |
            Select-Object -First 1
        if ($latest) { $ManifestPath = $latest.FullName }
    }
}

if (-not $Snapshot -and -not $Compare) {
    throw 'Specify -Snapshot or -Compare.'
}
if (-not (Test-Path -LiteralPath $GameDir -PathType Container)) {
    throw "Game directory not found: $GameDir"
}

$resolvedRoot = (Get-Item -LiteralPath $GameDir).FullName.TrimEnd('\')

function Get-Manifest([string]$Root) {
    $items = Get-ChildItem -LiteralPath $Root -Recurse -Force -ErrorAction Stop |
        Where-Object { -not $_.PSIsContainer } |
        Sort-Object FullName |
        ForEach-Object {
            [pscustomobject]@{
                path = $_.FullName.Substring($Root.Length).TrimStart('\')
                size = [int64]$_.Length
                mtimeUtc = $_.LastWriteTimeUtc.ToString('o')
            }
        }
    return @($items)
}

if ($Snapshot) {
    $parent = Split-Path -Parent $ManifestPath
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $entries = Get-Manifest $resolvedRoot
    $payload = [pscustomobject]@{
        schema = 1
        capturedUtc = (Get-Date).ToUniversalTime().ToString('o')
        gameDir = $resolvedRoot
        fileCount = $entries.Count
        totalBytes = [int64](($entries | Measure-Object -Property size -Sum).Sum)
        files = $entries
    }
    $payload | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ManifestPath -Encoding UTF8
    Write-Host ("SNAPSHOT OK: {0} files ({1:N2} GB) -> {2}" -f $payload.fileCount, ($payload.totalBytes / 1GB), $ManifestPath)
}

if ($Compare) {
    if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
        throw "Manifest not found: $ManifestPath. Run with -Snapshot first."
    }
    $saved = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $current = Get-Manifest $resolvedRoot
    $oldMap = @{}
    foreach ($e in $saved.files) { $oldMap[$e.path] = $e }
    $newMap = @{}
    foreach ($e in $current) { $newMap[$e.path] = $e }

    $added = @($current | Where-Object { -not $oldMap.ContainsKey($_.path) } | ForEach-Object { $_.path })
    $removed = @($saved.files | Where-Object { -not $newMap.ContainsKey($_.path) } | ForEach-Object { $_.path })
    $modified = @()
    foreach ($e in $current) {
        if ($oldMap.ContainsKey($e.path)) {
            $prev = $oldMap[$e.path]
            if ($prev.size -ne $e.size -or $prev.mtimeUtc -ne $e.mtimeUtc) {
                $modified += "$($e.path) (size $($prev.size)->$($e.size), mtime $($prev.mtimeUtc)->$($e.mtimeUtc))"
            }
        }
    }

    if ($added.Count -eq 0 -and $removed.Count -eq 0 -and $modified.Count -eq 0) {
        Write-Host ("COMPARE OK: 0 differences across {0} files in {1}" -f $current.Count, $resolvedRoot)
        exit 0
    }

    Write-Warning "GAME FOLDER CHANGED!"
    if ($added.Count) { Write-Host "Added ($($added.Count)): $($added -join ', ')" }
    if ($removed.Count) { Write-Host "Removed ($($removed.Count)): $($removed -join ', ')" }
    if ($modified.Count) { Write-Host "Modified ($($modified.Count)): $($modified -join '; ')" }
    exit 2
}
