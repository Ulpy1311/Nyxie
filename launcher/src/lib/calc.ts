import type { Hardware, LaunchOptions, Values } from '../types'

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'unknown'

export interface HardwarePlan {
  vendor: GpuVendor
  vendorLabel: string
  gpuShort: string
  gpuArch: string
  gpuTier: number
  vramGiB: number
  ramGiB: number
  cores: number
  physicalCores: number
  pCores: number
  eCores: number
  l1CacheKb: number
  l2CacheKb: number
  l3CacheKb: number
  cpuCacheSummary: string
  rtxGen: number | null
  amdRdnaGen: number | null
  intelArcGen: number | null
  supportsDxr: boolean
  supportsDlss: boolean
  supportsNativeDlssFg: boolean
  supportsAntilag2: boolean
  supportsXell: boolean
  nvidiaDriver: string | null
  monitorText: string
  nativeRes: string
  recommendedConsole: 'series-s' | 'series-x'
  recommendedRt: 'hardware' | 'off'
  recommendedUpscaler: 'dlss' | 'fsr' | 'xess'
  recommendedScale: string
  recommendedFgGen: 'dlss' | 'fsr' | 'xess'
  recommendedFgMult: string
  recommendedWorkers: number
  advisoryNote: string
}

export interface SettingRecommendation {
  value: string
  label: string
}

const SCALE_RATIOS: Record<string, number> = {
  default: 0.5,
  native: 1.0,
  'ultra quality': 0.77,
  quality: 2 / 3,
  balanced: 0.58,
  performance: 0.5,
  'ultra performance': 1 / 3,
}

export function detectGpuVendor(hw?: Hardware): GpuVendor {
  if (!hw) return 'unknown'
  if (hw.gpuVendor === 'nvidia' || hw.gpuVendor === 'amd' || hw.gpuVendor === 'intel') {
    return hw.gpuVendor
  }
  const vid = hw.vendorId
  const name = (hw.gpu ?? '').toLowerCase()
  if (vid === 0x10de || /nvidia|geforce|rtx|gtx/.test(name)) return 'nvidia'
  if (vid === 0x1002 || /amd|radeon|rx\s/.test(name)) return 'amd'
  if (vid === 0x8086 || /intel|arc\s/.test(name)) return 'intel'
  return 'unknown'
}

export function compactGpuName(gpu?: string | null): string {
  if (!gpu) return 'GPU not reported'
  return gpu
    .replace(/\bNVIDIA\s+GeForce\s+/gi, '')
    .replace(/\bAMD\s+Radeon\s+/gi, 'Radeon ')
    .replace(/\bIntel\(R\)\s+/gi, 'Intel ')
    .replace(/\(TM\)|\(R\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function compactCpuName(cpu?: string | null): string {
  if (!cpu) return 'CPU not reported'
  return cpu
    .replace(/\b(AMD|Intel\(R\)|Core\(TM\)|Processor|with Radeon Graphics)\b/gi, '')
    .replace(/\(TM\)|\(R\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseResolution(res: string): { w: number; h: number } {
  const m = /^(\d+)x(\d+)$/i.exec(res.trim())
  if (!m) return { w: 1920, h: 1080 }
  return { w: Number(m[1]), h: Number(m[2]) }
}

/** Round internal render resolution to even dimensions matching larp-game scale ratios. */
export function computeRenderResolution(
  outputRes: string,
  scaleMode: string,
): {
  rw: number
  rh: number
  ow: number
  oh: number
  ratio: number
} {
  const { w: ow, h: oh } = parseResolution(outputRes)
  const ratio = SCALE_RATIOS[scaleMode.toLowerCase()] ?? 0.5
  const rw = Math.max(320, Math.round((ow * ratio) / 2) * 2)
  const rh = Math.max(180, Math.round((oh * ratio) / 2) * 2)
  return { rw, rh, ow, oh, ratio }
}

function formatCacheSizeKb(kb: number): string {
  if (!kb) return ''
  if (kb >= 1024) {
    const mb = kb / 1024
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`
  }
  return `${kb} KB`
}

export function buildHardwarePlan(hw?: Hardware): HardwarePlan {
  const vendor = detectGpuVendor(hw)
  const vendorLabel =
    vendor === 'nvidia' ? 'NVIDIA' : vendor === 'amd' ? 'AMD' : vendor === 'intel' ? 'Intel' : 'Unknown'
  const vramGiB = hw?.vramBytes ? +(hw.vramBytes / 1024 ** 3).toFixed(1) : 0
  const ramGiB = hw?.totalRamBytes ? Math.round(hw.totalRamBytes / 1024 ** 3) : 0
  const cores = hw?.logicalCores || 8
  const physicalCores = hw?.physicalCores || Math.max(1, Math.floor(cores / 2))
  const pCores = hw?.pCores ?? 0
  const eCores = hw?.eCores ?? 0
  const l1CacheKb = hw?.l1CacheKb ?? 0
  const l2CacheKb = hw?.l2CacheKb ?? 0
  const l3CacheKb = hw?.l3CacheKb ?? 0
  const rtxGen = hw?.rtxGen ?? null
  const amdRdnaGen = hw?.amdRdnaGen ?? null
  const intelArcGen = hw?.intelArcGen ?? null

  const supportsDxr =
    hw?.supportsDxr ??
    (vendor === 'nvidia' ? rtxGen !== null : vendor === 'amd' ? (amdRdnaGen ?? 0) >= 2 : vendor === 'intel')
  const supportsDlss = hw?.supportsDlss ?? (vendor === 'nvidia' && rtxGen !== null)
  const supportsNativeDlssFg = hw?.supportsNativeDlssFg ?? (vendor === 'nvidia' && (rtxGen ?? 0) >= 40)
  const supportsAntilag2 = hw?.supportsAntilag2 ?? vendor === 'amd'
  const supportsXell = hw?.supportsXell ?? vendor === 'intel'

  const gpuTier =
    hw?.gpuTier ?? (vramGiB >= 15.5 ? 4 : vramGiB >= 11.5 ? 3 : vramGiB >= 7.5 ? 2 : 1)
  const gpuArch =
    hw?.gpuArch ||
    (supportsDlss
      ? `GeForce RTX ${rtxGen ?? ''}`.trim()
      : vendor === 'nvidia'
        ? 'GeForce GTX'
        : vendor === 'amd'
          ? 'AMD Radeon'
          : vendor === 'intel'
            ? 'Intel Arc'
            : 'DX12 Adapter')

  const mw = hw?.monitorWidth ?? 1920
  const mh = hw?.monitorHeight ?? 1080
  const nativeRes = `${mw}x${mh}`
  const pixels = mw * mh

  const recommendedConsole: 'series-s' | 'series-x' =
    vramGiB >= 11.5 && gpuTier >= 3 ? 'series-x' : 'series-s'
  const recommendedRt: 'hardware' | 'off' =
    !supportsDxr || (gpuTier <= 1 && vramGiB < 8) ? 'off' : 'hardware'
  const recommendedUpscaler: 'dlss' | 'fsr' | 'xess' = supportsDlss
    ? 'dlss'
    : vendor === 'intel'
      ? 'xess'
      : 'fsr'

  let recommendedScale = 'quality'
  if (pixels >= 7680 * 2160) {
    recommendedScale = gpuTier >= 4 ? 'performance' : 'ultra performance'
  } else if (pixels >= 3840 * 2160) {
    recommendedScale = gpuTier >= 4 ? 'balanced' : 'performance'
  } else if (pixels >= 2560 * 1440) {
    recommendedScale = gpuTier >= 3 ? 'quality' : 'balanced'
  } else {
    recommendedScale = gpuTier >= 2 ? 'quality' : 'balanced'
  }

  const recommendedFgGen: 'dlss' | 'fsr' | 'xess' = supportsDlss
    ? 'dlss'
    : vendor === 'intel'
      ? 'xess'
      : 'fsr'
  const recommendedFgMult =
    supportsNativeDlssFg || supportsDlss || supportsAntilag2 || supportsXell ? '2x' : 'off'
  const recommendedWorkers = Math.min(8, Math.max(5, pCores > 0 ? pCores : physicalCores))

  const cacheParts: string[] = []
  if (l1CacheKb > 0) cacheParts.push(`L1 ${formatCacheSizeKb(l1CacheKb)}`)
  if (l2CacheKb > 0) cacheParts.push(`L2 ${formatCacheSizeKb(l2CacheKb)}`)
  if (l3CacheKb > 0) cacheParts.push(`L3 ${formatCacheSizeKb(l3CacheKb)}`)
  const cpuCacheSummary = cacheParts.length > 0 ? cacheParts.join(' / ') : `${physicalCores}C / ${cores}T`

  const monitorText =
    hw?.monitorWidth && hw?.monitorHeight
      ? `${hw.monitorWidth}x${hw.monitorHeight}${hw.monitorHz ? ` @ ${hw.monitorHz}Hz` : ''}`
      : '1920x1080'

  let advisoryNote = ''
  if (vendor === 'nvidia' && !supportsDlss) {
    advisoryNote =
      'GTX GPU detected (no hardware RT/Tensor cores): keep Hardware Ray Tracing Off and use FSR/XeSS upscaling with FSR 2x Frame Gen.'
  } else if (vendor === 'nvidia' && supportsDlss && !supportsNativeDlssFg) {
    advisoryNote =
      'RTX 20/30 Ampere/Turing: DLSS 4 + Ray Reconstruction supported natively; MFG-Unlocker unlocks DLSS Frame Generation on RTX 20/30.'
  } else if (vendor === 'nvidia' && supportsNativeDlssFg) {
    advisoryNote =
      'RTX 40/50 detected: full hardware DLSS Super Resolution, Frame Generation, Reflex, and Ray Reconstruction supported.'
  } else if (vendor === 'amd' && !supportsDxr) {
    advisoryNote =
      'RDNA 1 (RX 5000) has no hardware Ray Accelerators: keep Hardware Ray Tracing Off, use FSR 3.1 + AMD Anti-Lag 2 for best frame pacing.'
  } else if (vendor === 'amd') {
    advisoryNote =
      'AMD RDNA 2/3/4 detected: pair FSR 3.1 or XeSS with AMD Anti-Lag 2 DX12 latency pacing and FSR 2x Frame Generation.'
  } else if (vendor === 'intel') {
    advisoryNote =
      'Intel Arc detected: native XMX XeSS scaling, up to 4x XeSS Frame Generation, and Intel XeLL low-latency pacing available.'
  } else {
    advisoryNote = 'Configure settings manually from Xbox console defaults or apply suggested per-GPU values.'
  }

  return {
    vendor,
    vendorLabel,
    gpuShort: compactGpuName(hw?.gpu),
    gpuArch,
    gpuTier,
    vramGiB,
    ramGiB,
    cores,
    physicalCores,
    pCores,
    eCores,
    l1CacheKb,
    l2CacheKb,
    l3CacheKb,
    cpuCacheSummary,
    rtxGen,
    amdRdnaGen,
    intelArcGen,
    supportsDxr,
    supportsDlss,
    supportsNativeDlssFg,
    supportsAntilag2,
    supportsXell,
    nvidiaDriver: hw?.nvidiaDriver ?? null,
    monitorText,
    nativeRes,
    recommendedConsole,
    recommendedRt,
    recommendedUpscaler,
    recommendedScale,
    recommendedFgGen,
    recommendedFgMult,
    recommendedWorkers,
    advisoryNote,
  }
}

export function formatUpscalerModeLabel(ch: string): string {
  switch (ch.toLowerCase()) {
    case 'default':
      return 'Auto'
    case 'native':
      return 'Native'
    case 'ultra quality':
      return 'Ultra Quality'
    case 'quality':
      return 'Quality'
    case 'balanced':
      return 'Balanced'
    case 'performance':
      return 'Performance'
    case 'ultra performance':
      return 'Ultra Performance'
    default:
      return ch
  }
}

export function formatResolutionChoiceLabel(res: string): string {
  const map: Record<string, string> = {
    '7680x4320': '7680x4320 (8K UHD)',
    '7680x3200': '7680x3200 (8K 21:9)',
    '7680x2160': '7680x2160 (Dual 4K 32:9)',
    '5120x2880': '5120x2880 (5K 16:9)',
    '5120x2160': '5120x2160 (5K2K 21:9)',
    '5120x1440': '5120x1440 (DQHD 32:9)',
    '3840x2400': '3840x2400 (WQUXGA 16:10)',
    '3840x2160': '3840x2160 (4K UHD)',
    '3840x1600': '3840x1600 (WQHD+ 21:9)',
    '3840x1080': '3840x1080 (DFHD 32:9)',
    '3440x1440': '3440x1440 (UWQHD 21:9)',
    '2560x1600': '2560x1600 (WQXGA 16:10)',
    '2560x1440': '2560x1440 (2K QHD)',
    '2560x1080': '2560x1080 (UWFHD 21:9)',
    '1920x1200': '1920x1200 (WUXGA 16:10)',
    '1920x1080': '1920x1080 (FHD)',
    '1680x1050': '1680x1050 (WSXGA+ 16:10)',
    '1664x936': '1664x936 (936p)',
    '1600x1200': '1600x1200 (UXGA 4:3)',
    '1600x900': '1600x900 (HD+ 16:9)',
    '1440x1080': '1440x1080 (4:3)',
    '1440x900': '1440x900 (16:10)',
    '1280x1024': '1280x1024 (SXGA 5:4)',
    '1280x800': '1280x800 (WXGA 16:10)',
    '1280x720': '1280x720 (HD)',
    '1024x768': '1024x768 (XGA 4:3)',
  }
  return map[res] ?? res
}

/**
 * Computes VODKA-style per-setting hardware suggestion without forcing presets.
 * Returns null if the current value already matches or no hardware advice applies.
 */
export function getRecommendedSettingValue(
  key: string,
  plan: HardwarePlan,
  launch: LaunchOptions,
  values: Values,
): SettingRecommendation | null {
  switch (key) {
    case 'console': {
      const target = plan.recommendedConsole
      return launch.console !== target
        ? { value: target, label: target === 'series-x' ? 'Series X' : 'Series S' }
        : null
    }
    case 'rt': {
      const target = plan.recommendedRt
      return launch.rt !== target
        ? { value: target, label: target === 'hardware' ? 'On (DXR)' : 'Off' }
        : null
    }
    case 'upscaler': {
      const cur = values.upscaler ?? 'default'
      if (cur === plan.recommendedUpscaler) return null
      const lbl =
        plan.recommendedUpscaler === 'dlss'
          ? 'DLSS'
          : plan.recommendedUpscaler === 'xess'
            ? 'Intel XeSS'
            : 'FSR'
      return { value: plan.recommendedUpscaler, label: lbl }
    }
    case 'upscaler_mode': {
      const cur = values.upscaler_mode ?? 'default'
      if (cur === plan.recommendedScale) return null
      return { value: plan.recommendedScale, label: formatUpscalerModeLabel(plan.recommendedScale) }
    }
    case 'frame_rate': {
      const cur = values.frame_rate ?? 'default'
      if (cur === '60' || cur === '120') return null
      return { value: '60', label: '60 fps' }
    }
    case 'frame_generator': {
      const cur = values.frame_generator ?? 'default'
      if (cur === plan.recommendedFgGen) return null
      const lbl =
        plan.recommendedFgGen === 'dlss'
          ? 'DLSS'
          : plan.recommendedFgGen === 'xess'
            ? 'Intel XeSS'
            : 'FSR'
      return { value: plan.recommendedFgGen, label: lbl }
    }
    case 'frame_generation': {
      const cur = values.frame_generation ?? 'default'
      if (cur === plan.recommendedFgMult) return null
      return {
        value: plan.recommendedFgMult,
        label: plan.recommendedFgMult === 'off' ? 'Off' : plan.recommendedFgMult,
      }
    }
    case 'reflex': {
      if (plan.vendor !== 'nvidia') return null
      const cur = values.reflex ?? 'default'
      if (cur === 'on' || cur === 'boost' || cur === 'default') return null
      return { value: 'on', label: 'On' }
    }
    case 'anti_lag': {
      if (!plan.supportsAntilag2) return null
      const cur = values.anti_lag ?? 'default'
      if (cur === 'on') return null
      return { value: 'on', label: 'On' }
    }
    case 'intel_xell': {
      if (!plan.supportsXell) return null
      const cur = values.intel_xell ?? 'default'
      if (cur === 'on') return null
      return { value: 'on', label: 'On' }
    }
    case 'dlssPreset': {
      if (!plan.supportsDlss || launch.dlssPreset === 'K') return null
      return { value: 'K', label: 'Preset K (Transformer Sharp)' }
    }
    case 'anisotropy': {
      if (launch.anisotropy === '16') return null
      return { value: '16', label: '16x' }
    }
    case 'mipBiasMode': {
      if (launch.mipBiasMode === 'auto') return null
      return { value: 'auto', label: 'Auto (Sharp)' }
    }
    case 'texture_detail': {
      const want = plan.vramGiB > 0 && plan.vramGiB < 7.5 ? '1 level down' : 'full'
      const cur = values.texture_detail ?? 'default'
      if (cur === want || (want === 'full' && cur === 'default')) return null
      return { value: want, label: want }
    }
    case 'subrenderWorkers': {
      if (launch.subrenderWorkers === plan.recommendedWorkers) return null
      return { value: String(plan.recommendedWorkers), label: `${plan.recommendedWorkers} threads` }
    }
    default:
      return null
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')} GiB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1).replace(/\.0$/, '')} MiB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`
  return `${Math.round(bytes)} B`
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
}
