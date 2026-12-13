<#
.SYNOPSIS
Parses a Nyxie launcher.log into a structured Markdown A/B comparison report.
.EXAMPLE
.\scripts\session-report.ps1 -LogPath "..\Report\baseline-5.0.2\launcher.log" -OutPath "..\Report\baseline-5.0.2\session-report.md"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$LogPath,
    [string]$OutPath
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $LogPath -PathType Leaf)) {
    throw "Log file not found: $LogPath"
}

$lines = [System.IO.File]::ReadAllLines((Resolve-Path -LiteralPath $LogPath).Path)

$buildId = ($lines | Select-String 'NYXIE-BUILD-ID:([0-9a-f-]+)' | Select-Object -Last 1)
$buildText = if ($buildId) { $buildId.Matches[0].Groups[1].Value } else { 'unknown' }

$settingsLines = @($lines | Select-String '^\s*\[stdout\] settings\s+' | ForEach-Object { $_.Line.Trim() })
$firstDlss = ($lines | Select-String 'DLSS: first frame evaluated|upscaler: the title''s first upscaler dispatch' | Select-Object -First 1)
$mipBiasLines = @($lines | Select-String 'LARP_MIP_BIAS:|LARP_ANISOTROPY:|LARP_RR_PRESET|DLSS per-mode render presets active|Depth-Aware RCAS' | ForEach-Object { $_.Line.Trim() })
$fgLines = @($lines | Select-String 'DLSS frame generation:|XeSS frame generation:|FSR frame generation:' | ForEach-Object { $_.Line.Trim() })

# Card memory summaries
$cardUsed = New-Object System.Collections.Generic.List[double]
$keptMb = New-Object System.Collections.Generic.List[double]
$refusedTotal = 0
$maxLevel = 0
$lastSummary = $null
foreach ($l in $lines) {
    if ($l -match 'card memory summary .*card_mb=(\d+) budget_mb=(\d+) target_mb=(\d+) .*kept_mb=(\d+) .*refused=(\d+) level=(\d+)') {
        [void]$cardUsed.Add([double]$Matches[1])
        [void]$keptMb.Add([double]$Matches[4])
        $refusedTotal += [int64]$Matches[5]
        $lvl = [int]$Matches[6]
        if ($lvl -gt $maxLevel) { $maxLevel = $lvl }
        $lastSummary = $l
    }
}

# New Fase 1 image telemetry lines (if present)
$imgTele = @($lines | Select-String 'image telemetry:' | ForEach-Object { $_.Line.Trim() })

# Hitches
$hitches = @($lines | Where-Object { $_ -match 'hitch: frame interval exceeded threshold' })
$hitchDt = New-Object System.Collections.Generic.List[double]
$hitchCause = @{ gpu_wait = 0; thin_wait = 0; reflex = 0; prep = 0; frame_wait = 0; pso_wait = 0; other = 0 }
foreach ($h in $hitches) {
    if ($h -match 'dt_ms=(\d+\.\d+)') { [void]$hitchDt.Add([double]$Matches[1]) }
    $pairs = @{}
    foreach ($k in 'gpu_wait_ms','thin_wait_ms','reflex_ms','prep_ms','frame_wait_ms','pso_wait_ms') {
        if ($h -match "$k=(\d+\.\d+)") { $pairs[$k] = [double]$Matches[1] } else { $pairs[$k] = 0.0 }
    }
    $top = $pairs.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 1
    if ($top.Value -ge 5.0) {
        $bucket = $top.Key -replace '_ms$',''
        $hitchCause[$bucket]++
    } else {
        $hitchCause['other']++
    }
}

# Non-hitch warnings/errors normalized
$warnGroups = @{}
foreach ($l in $lines) {
    if ($l -match ' (WARN|ERROR) ' -and $l -notmatch 'hitch: frame interval exceeded threshold') {
        $norm = ($l -replace '^\[stderr\] \S+\s+','') -replace '0x[0-9a-fA-F]+','0xHEX' -replace '\d+(\.\d+)?','N'
        if (-not $warnGroups.ContainsKey($norm)) { $warnGroups[$norm] = 0 }
        $warnGroups[$norm]++
    }
}

function Stats([System.Collections.Generic.List[double]]$xs) {
    if ($xs.Count -eq 0) { return 'n/a' }
    $sorted = $xs.ToArray() | Sort-Object
    $avg = ($sorted | Measure-Object -Average).Average
    $p95 = $sorted[[int][Math]::Floor(($sorted.Count - 1) * 0.95)]
    return ("min {0:N0} / avg {1:N0} / p95 {2:N0} / max {3:N0}" -f $sorted[0], $avg, $p95, $sorted[$sorted.Count - 1])
}

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine("# Nyxie Session Report")
[void]$sb.AppendLine("")
[void]$sb.AppendLine("- **Log:** ``$LogPath`` ($($lines.Count) lines)")
[void]$sb.AppendLine("- **Build ID:** ``$buildText``")
if ($firstDlss) { [void]$sb.AppendLine("- **First upscaler line:** ``$($firstDlss.Line.Trim())``") }
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Settings & Sampler/Mip Info")
foreach ($s in ($settingsLines | Select-Object -First 5)) { [void]$sb.AppendLine("- ``$s``") }
if ($mipBiasLines.Count -eq 0) {
    [void]$sb.AppendLine("- *No ``LARP_MIP_BIAS`` or ``LARP_ANISOTROPY`` info lines logged (both inactive/unset).*")
} else {
    foreach ($m in $mipBiasLines) { [void]$sb.AppendLine("- ``$m``") }
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Card Memory & Texture Cache ($($cardUsed.Count) samples)")
[void]$sb.AppendLine("- **VRAM used (card_mb):** $(Stats $cardUsed) MB")
[void]$sb.AppendLine("- **Kept texture cache (kept_mb):** $(Stats $keptMb) MB")
[void]$sb.AppendLine("- **Total pool refused:** $refusedTotal · **Max pressure level:** $maxLevel")
if ($lastSummary) { [void]$sb.AppendLine("- **Last summary:** ``$($lastSummary.Trim())``") }
if ($imgTele.Count -gt 0) {
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## Image Telemetry (latest 5)")
    foreach ($t in ($imgTele | Select-Object -Last 5)) { [void]$sb.AppendLine("- ``$t``") }
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Frame Hitches ($($hitches.Count) total)")
if ($hitchDt.Count -gt 0) {
    [void]$sb.AppendLine("- **dt_ms:** $(Stats $hitchDt)")
    $causeStr = ($hitchCause.GetEnumerator() | Sort-Object Value -Descending | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', '
    [void]$sb.AppendLine("- **Dominant wait breakdown:** $causeStr")
}
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Frame Generation Events (first 10 + last 5)")
$fgShow = @($fgLines | Select-Object -First 10)
if ($fgLines.Count -gt 10) { $fgShow += $fgLines | Select-Object -Last 5 }
foreach ($f in $fgShow) { [void]$sb.AppendLine("- ``$f``") }
[void]$sb.AppendLine("")
[void]$sb.AppendLine("## Non-Hitch Warnings / Errors ($($warnGroups.Count) distinct)")
foreach ($kv in ($warnGroups.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 30)) {
    [void]$sb.AppendLine("- **$($kv.Value)x** ``$($kv.Key)``")
}

$md = $sb.ToString()
if ($OutPath) {
    $resolvedOut = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutPath)
    $parent = Split-Path -Parent $resolvedOut
    if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    [System.IO.File]::WriteAllText($resolvedOut, $md, [System.Text.Encoding]::UTF8)
    Write-Host "REPORT OK -> $resolvedOut"
} else {
    Write-Output $md
}
