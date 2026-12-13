import type { Definition, Hardware, LaunchOptions, Values } from '../types'
import { detectGpuVendor } from '../lib/calc'

export interface CompatContext {
  hw?: Hardware
  values: Values
  launch: LaunchOptions
}

export interface FieldCompatibility {
  disabled: boolean
  reason?: string
}

export interface OptionCompatibility {
  disabled: boolean
  reason?: string
}

export function effVal(values: Values, key: string): string {
  return values[key] ?? 'default'
}

export function getFieldCompatibility(key: string, ctx: CompatContext): FieldCompatibility {
  const vendor = detectGpuVendor(ctx.hw)
  const nvidia = vendor === 'nvidia'
  const amd = vendor === 'amd'
  const intel = vendor === 'intel'
  const supportsDlss = ctx.hw?.supportsDlss ?? (nvidia && (ctx.hw?.rtxGen ?? 0) >= 20)
  const supportsDxr =
    ctx.hw?.supportsDxr ??
    (nvidia ? supportsDlss : amd ? (ctx.hw?.amdRdnaGen ?? 2) >= 2 : intel)
  const upscaler = effVal(ctx.values, 'upscaler')
  const effectiveUpscaler =
    upscaler === 'default' ? (supportsDlss ? 'dlss' : intel ? 'xess' : 'fsr') : upscaler
  const rtOff = ctx.launch.rt === 'off'
  const fgGen = effVal(ctx.values, 'frame_generator')
  const effectiveFgGen =
    fgGen === 'default' ? (supportsDlss ? 'dlss' : intel ? 'xess' : 'fsr') : fgGen

  if (key === 'reflex' || key === 'frame_warp') {
    if (!nvidia) {
      return { disabled: true, reason: 'Requires an NVIDIA GPU.' }
    }
  }

  if (key === 'dlssInt8' || key.startsWith('dlssPreset')) {
    if (!supportsDlss) {
      return { disabled: true, reason: 'Requires an NVIDIA RTX GPU.' }
    }
    if (effectiveUpscaler !== 'dlss') {
      return { disabled: true, reason: 'Active only while Upscaler is DLSS.' }
    }
  }

  if (key === 'anti_lag') {
    if (!amd) {
      return { disabled: true, reason: 'Requires an AMD Radeon GPU (RX 5000 / RDNA or newer).' }
    }
  }

  if (key === 'intel_xell') {
    if (!intel) {
      return { disabled: true, reason: 'Requires an Intel Arc GPU.' }
    }
    if (effectiveFgGen === 'xess' && effVal(ctx.values, 'frame_generation') !== 'off' && effVal(ctx.values, 'frame_generation') !== 'default') {
      return { disabled: false, reason: 'Managed automatically while XeSS Frame Generation is active.' }
    }
  }

  if (key === 'upscaler_sharpening') {
    if (upscaler === 'off') {
      return { disabled: true, reason: 'Enable DLSS, FSR, or XeSS to apply upscaler sharpening.' }
    }
  }

  if (key === 'upscaler_sharpener') {
    if (effectiveUpscaler !== 'dlss' && effectiveUpscaler !== 'xess') {
      return { disabled: true, reason: 'Sharpener selector applies to DLSS or XeSS output.' }
    }
  }

  if (key === 'useMfgUnlocker' || key === 'mfgUnlocker') {
    if (!supportsDlss) {
      return { disabled: true, reason: 'MFG-Unlocker targets NVIDIA RTX GPUs.' }
    }
    if (key === 'mfgUnlocker' && !ctx.launch.useMfgUnlocker) {
      return { disabled: true, reason: 'Turn on Enable MFG-Unlocker bridge to set a custom DLL.' }
    }
  }

  if (key === 'frame_generation') {
    if (upscaler === 'off') {
      return { disabled: true, reason: 'Frame generation requires DLSS, FSR, or XeSS upscaling.' }
    }
    if (effectiveFgGen === 'dlss' && !supportsDlss) {
      return { disabled: true, reason: 'DLSS frame generation requires an NVIDIA RTX GPU.' }
    }
  }

  if (key === 'rt' && !supportsDxr && ctx.launch.rt !== 'off') {
    return {
      disabled: false,
      reason: 'No hardware ray-tracing cores detected on this GPU; DXR Off is recommended for higher FPS.',
    }
  }

  if (key === 'ray_reconstruction') {
    if (rtOff) return { disabled: true, reason: 'Hardware Ray Tracing is Off.' }
    if (!supportsDlss) return { disabled: true, reason: 'Ray Reconstruction requires an NVIDIA RTX GPU.' }
    if (effectiveUpscaler !== 'dlss') {
      return { disabled: true, reason: 'Ray Reconstruction requires DLSS upscaling.' }
    }
  }

  if (key === 'compilerGuard' && !amd) {
    return { disabled: true, reason: 'Applies to AMD Radeon GPUs (automatically skipped on NVIDIA/Intel).' }
  }

  if (key === 'rrPreset' || key === 'rtFastTrace' || key === 'rtDenoiser' || key === 'rtDispatchGuard') {
    if (rtOff) return { disabled: true, reason: 'Hardware Ray Tracing is Off.' }
    if (key === 'rrPreset' && effVal(ctx.values, 'ray_reconstruction') !== 'on') {
      return { disabled: true, reason: 'Enable Ray Reconstruction first.' }
    }
  }

  if (key === 'mipBias' && ctx.launch.mipBiasMode !== 'custom') {
    return { disabled: true, reason: 'Switch Texture LOD bias mode to Custom to edit manually.' }
  }

  if (key === 'dsTriggerStrength' && !ctx.launch.dsTriggers) {
    return { disabled: true, reason: 'DualSense adaptive triggers are disabled.' }
  }

  if (key === 'audioBufferMs' && ctx.launch.audioMuted) {
    return { disabled: false, reason: 'Game audio is muted at launch.' }
  }

  return { disabled: false }
}

export function getOptionCompatibility(
  key: string,
  optionValue: string,
  ctx: CompatContext,
): OptionCompatibility {
  if (optionValue === 'default') return { disabled: false }
  const vendor = detectGpuVendor(ctx.hw)
  const nvidia = vendor === 'nvidia'
  const intel = vendor === 'intel'
  const supportsDlss = ctx.hw?.supportsDlss ?? (nvidia && (ctx.hw?.rtxGen ?? 0) >= 20)

  if ((key === 'upscaler' || key === 'frame_generator') && optionValue === 'dlss' && !supportsDlss) {
    return { disabled: true, reason: 'Requires an NVIDIA RTX GPU.' }
  }

  if (key === 'frame_generation') {
    const rawGen = effVal(ctx.values, 'frame_generator')
    const gen = rawGen === 'default' ? (supportsDlss ? 'dlss' : intel ? 'xess' : 'fsr') : rawGen

    if (gen === 'fsr' && ['3x', '4x', '5x', '6x'].includes(optionValue)) {
      return { disabled: true, reason: 'AMD FSR Frame Generation supports 2x only.' }
    }
    if (gen === 'xess') {
      if (!intel && ['3x', '4x', '5x', '6x'].includes(optionValue)) {
        return { disabled: true, reason: 'XeSS Frame Generation is limited to 2x on non-Intel GPUs.' }
      }
      if (intel && ['5x', '6x'].includes(optionValue)) {
        return { disabled: true, reason: 'Intel XeSS Frame Generation supports up to 4x on Intel Arc.' }
      }
    }
    if (gen === 'dlss') {
      if (!supportsDlss && optionValue !== 'off') {
        return { disabled: true, reason: 'Requires an NVIDIA RTX GPU.' }
      }
      const rtxGen = ctx.hw?.rtxGen ?? null
      const unlocker = ctx.launch.useMfgUnlocker
      if (supportsDlss && rtxGen !== null && rtxGen < 40 && !unlocker && optionValue !== 'off') {
        return { disabled: true, reason: 'RTX 20/30 requires Enable MFG-Unlocker bridge for DLSS FG.' }
      }
      if (
        supportsDlss &&
        rtxGen === 40 &&
        !unlocker &&
        ['3x', '4x', '5x', '6x'].includes(optionValue)
      ) {
        return { disabled: true, reason: 'RTX 40 requires MFG-Unlocker for 3x to 6x multipliers.' }
      }
    }
  }

  return { disabled: false }
}

/** Format human-readable timing label from backend Definition description. */
export function formatApplyTiming(def: Pick<Definition, 'launchOnly' | 'description'>): {
  label: string
  tone: 'live' | 'reset' | 'restart'
} {
  if (def.launchOnly) return { label: 'On launch', tone: 'restart' }
  const lower = def.description.toLowerCase()
  if (lower.includes('at once') || lower.includes('live')) return { label: 'Live', tone: 'live' }
  if (lower.includes('frame reset') || lower.includes('renderer')) {
    return { label: 'Renderer reset', tone: 'reset' }
  }
  return { label: 'Next start', tone: 'restart' }
}
