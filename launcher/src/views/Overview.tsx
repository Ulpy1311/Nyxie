import React from 'react'
import { useLauncher } from '../store/LauncherContext'
import {
  buildHardwarePlan,
  computeRenderResolution,
  formatBytes,
  getRecommendedSettingValue,
} from '../lib/calc'
import { LAUNCH_FIELDS } from '../data/settingsRegistry'
import { effVal } from '../lib/settingsLogic'
import { LaunchSettingRow, TitleSettingRow } from '../components/controls'
import type { LaunchOptions, Values } from '../types'

export const OverviewView: React.FC = () => {
  const {
    t,
    hardware,
    config,
    values,
    definitions,
    applyRecommendedSetup,
    packages,
    setupChecks,
    cacheTelemetry,
    lastAppliedInGame,
    setLibraryView,
  } = useLauncher()

  const plan = buildHardwarePlan(hardware)
  const verifiedCount = packages.filter(p => p.status === 'Verified').length
  const totalPkgs = packages.length || 9
  const setupWarns = setupChecks.filter(c => c.status === 'bad' || c.status === 'warn').length

  const res = config.launch.resolution === 'default' ? plan.nativeRes : config.launch.resolution
  const upscaler = effVal(values, 'upscaler')
  const scaleMode = effVal(values, 'upscaler_mode')
  const fg = effVal(values, 'frame_generation')
  const fgGen = effVal(values, 'frame_generator')
  const effectiveGen =
    fgGen === 'default'
      ? plan.supportsDlss
        ? 'DLSS'
        : plan.vendor === 'intel'
          ? 'XeSS'
          : 'FSR'
      : fgGen === 'xess'
        ? 'XeSS'
        : fgGen.toUpperCase()
  const dims = computeRenderResolution(res, upscaler === 'off' ? 'quality' : scaleMode)

  const rtLabel = config.launch.rt === 'off' ? 'DXR Off' : 'DXR On'
  const fgLabel = fg === 'off' || fg === 'default' ? 'FG Off' : `${effectiveGen} ${fg}`
  const seriesLabel = config.launch.console === 'series-x' ? 'Series X' : 'Series S'

  const quickFields: React.ReactNode[] = []
  const launchField = (k: string) => LAUNCH_FIELDS.find(f => f.key === k)
  const defField = (k: string) => definitions.get(k)

  const consoleField = launchField('console')
  if (consoleField) quickFields.push(<LaunchSettingRow key="console" field={consoleField} />)

  for (const key of [
    'resolution',
    'upscaler',
    'upscaler_mode',
    'frame_generator',
    'frame_generation',
    plan.vendor === 'amd' ? 'anti_lag' : plan.vendor === 'intel' ? 'intel_xell' : 'reflex',
  ]) {
    const def = defField(key)
    if (def) quickFields.push(<TitleSettingRow key={key} def={def} />)
  }

  const rtField = launchField('rt')
  if (rtField) quickFields.push(<LaunchSettingRow key="rt" field={rtField} />)

  const fpsDef = defField('frame_rate')
  if (fpsDef) quickFields.push(<TitleSettingRow key="frame_rate" def={fpsDef} />)

  if (plan.supportsDlss && (plan.rtxGen ?? 0) < 50) {
    const mfgField = launchField('useMfgUnlocker')
    if (mfgField) quickFields.push(<LaunchSettingRow key="useMfgUnlocker" field={mfgField} />)
  }

  const shaderLabel = cacheTelemetry
    ? `${cacheTelemetry.shaderBlobsCount.toLocaleString()} ${t('shaders')} / ${formatBytes(cacheTelemetry.createdPipelinesBytes ?? 0)}`
    : t('Scanning cache...')

  const cpuTopo =
    plan.pCores > 0
      ? `${plan.pCores}P+${plan.eCores}E (${plan.cores}T)`
      : `${plan.physicalCores}C/${plan.cores}T`

  const specs: { k: string; v: string; s: string }[] = [
    {
      k: `${t('Graphics')} (${plan.vendorLabel})`,
      v: hardware?.gpu ? `${plan.gpuShort} / ${plan.vramGiB} GiB` : t('Probing GPU...'),
      s: hardware
        ? `${plan.gpuArch}${hardware.nvidiaDriver ? ` / ${hardware.nvidiaDriver}` : ''} / PCI ${hardware.deviceId.toString(16).toUpperCase()}`
        : t('DirectX 12 adapter query'),
    },
    {
      k: t('Processor & Cache'),
      v: hardware?.cpuName || t('Probing CPU...'),
      s: hardware ? `${cpuTopo} / ${plan.cpuCacheSummary} / ${plan.ramGiB} GiB RAM` : t('System memory query'),
    },
    {
      k: t('Render Pipeline'),
      v: `${seriesLabel} / ${rtLabel}`,
      s: `${dims.rw}x${dims.rh} -> ${dims.ow}x${dims.oh} / ${fgLabel}`,
    },
    {
      k: t('Monitor & Cache'),
      v: plan.monitorText,
      s: `${verifiedCount}/${totalPkgs} ${t('Runtimes')} / ${shaderLabel}`,
    },
  ]

  // Compute pending hardware suggestions for one-click opt-in (never forced)
  const pendingTitleRecs: Values = {}
  const pendingLaunchRecs: Partial<LaunchOptions> = {}
  const recIniKeys = [
    'upscaler',
    'upscaler_mode',
    'frame_generator',
    'frame_generation',
    'frame_rate',
    'texture_detail',
    plan.vendor === 'nvidia' ? 'reflex' : plan.supportsAntilag2 ? 'anti_lag' : 'intel_xell',
  ]
  for (const k of recIniKeys) {
    if (!definitions.has(k)) continue
    const rec = getRecommendedSettingValue(k, plan, config.launch, values)
    if (rec) pendingTitleRecs[k] = rec.value
  }
  const consoleRec = getRecommendedSettingValue('console', plan, config.launch, values)
  if (consoleRec) pendingLaunchRecs.console = consoleRec.value
  const rtRec = getRecommendedSettingValue('rt', plan, config.launch, values)
  if (rtRec) pendingLaunchRecs.rt = rtRec.value
  const dlssRec = getRecommendedSettingValue('dlssPreset', plan, config.launch, values)
  if (dlssRec) pendingLaunchRecs.dlssPreset = dlssRec.value
  const anisoRec = getRecommendedSettingValue('anisotropy', plan, config.launch, values)
  if (anisoRec) pendingLaunchRecs.anisotropy = anisoRec.value
  const workersRec = getRecommendedSettingValue('subrenderWorkers', plan, config.launch, values)
  if (workersRec) pendingLaunchRecs.subrenderWorkers = Number(workersRec.value)

  const pendingCount = Object.keys(pendingTitleRecs).length + Object.keys(pendingLaunchRecs).length

  const capChips: { label: string; ok: boolean }[] = [
    { label: plan.supportsDxr ? 'DXR Supported' : 'No Hardware RT', ok: plan.supportsDxr },
    {
      label: plan.supportsDlss ? 'DLSS Supported' : plan.vendor === 'intel' ? 'XeSS XMX' : 'FSR 3.1',
      ok: true,
    },
    {
      label: plan.supportsNativeDlssFg
        ? 'DLSS FG Native'
        : plan.supportsDlss
          ? 'DLSS FG (Mod) / FSR'
          : plan.vendor === 'intel'
            ? 'XeSS 4x FG'
            : 'FSR 2x FG',
      ok: true,
    },
    {
      label:
        plan.vendor === 'nvidia'
          ? 'NVIDIA Reflex'
          : plan.supportsAntilag2
            ? 'AMD Anti-Lag 2'
            : plan.supportsXell
              ? 'Intel XeLL'
              : 'Standard Sync',
      ok: plan.vendor === 'nvidia' || plan.supportsAntilag2 || plan.supportsXell,
    },
  ]

  return (
    <div id="panel-overview" className="panel-pad">
      <div className="overview-split">
        <div>
          <div className="section-bar">
            <span className="section-overline">{t('Quick Settings')}</span>
            <button type="button" className="link-btn" onClick={() => setLibraryView('settings')}>
              {t('All game settings ->')}
            </button>
          </div>
          <div className="rows-box">
            {quickFields.length > 0 ? (
              quickFields
            ) : (
              <div className="empty-state">{t('Load game definitions via Settings to configure overrides.')}</div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="side-card">
            <div className="side-card-head">
              <span className="section-overline">{t('Hardware Spec')}</span>
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: '0.70rem' }}
                onClick={() => setLibraryView('setup')}
              >
                {setupWarns === 1
                  ? t('1 notice')
                  : setupWarns > 1
                    ? t('{0} warnings', setupWarns)
                    : t('PC Setup ->')}
              </button>
            </div>
            <div className="side-card-body" style={{ gap: 0 }}>
              {specs.map(sp => (
                <div className="spec-cell" key={sp.k}>
                  <span className="metric-k">{sp.k}</span>
                  <span className="metric-v">{sp.v}</span>
                  <span className="metric-s">{sp.s}</span>
                </div>
              ))}
              {lastAppliedInGame.length > 0 && (
                <div className="spec-cell">
                  <span className="metric-k">{t('Committed In-Game')}</span>
                  <span className="metric-s" style={{ color: 'var(--emerald-bright)' }}>
                    {lastAppliedInGame.join(', ')}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="side-card">
            <div className="side-card-head">
              <span className="section-overline">{t('Hardware Advisory')}</span>
              <span className="mono" style={{ fontSize: '0.67rem', color: 'var(--emerald-bright)' }}>
                {plan.gpuArch}
              </span>
            </div>
            <div className="side-card-body" style={{ gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {capChips.map(c => (
                  <span
                    key={c.label}
                    className={`status-chip ${c.ok ? 'ok' : 'warn'}`}
                    style={{ height: 21, fontSize: '0.66rem' }}
                  >
                    <span className="dot" />
                    <span>{t(c.label)}</span>
                  </span>
                ))}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                {t(plan.advisoryNote)}
              </div>
              {pendingCount > 0 ? (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => applyRecommendedSetup(pendingTitleRecs, pendingLaunchRecs)}
                >
                  {t('Apply Recommended Tweaks ({0})', pendingCount)}
                </button>
              ) : (
                <span className="mono" style={{ fontSize: '0.70rem', color: 'var(--emerald-bright)' }}>
                  {t('Settings match hardware advisory')}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
