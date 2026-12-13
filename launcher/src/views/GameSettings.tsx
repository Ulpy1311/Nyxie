import React, { useMemo, useRef } from 'react'
import { useLauncher } from '../store/LauncherContext'
import {
  ADVANCED_GROUP_ORDER,
  IGNORED_INI_KEYS,
  LAUNCH_FIELDS,
  PERF_PANEL_INI_KEYS,
  PICTURE_ADVANCED_INI_KEYS,
  PICTURE_PRIMARY_INI_KEYS,
  QUALITY_POSTFX_INI_KEYS,
  RT_INI_KEYS,
  SETTINGS_CATEGORIES,
  UPSCALING_PRIMARY_INI_KEYS,
  classifyAdvancedGroup,
  type SettingsCategory,
} from '../data/settingsRegistry'
import {
  buildHardwarePlan,
  computeRenderResolution,
  formatUpscalerModeLabel,
  getRecommendedSettingValue,
} from '../lib/calc'
import { effVal } from '../lib/settingsLogic'
import { KeybindsSection, LaunchSettingRow, TitleSettingRow } from '../components/controls'
import { Icon, NyxieEmblem } from '../components/Icons'
import type { LaunchOptions, Values } from '../types'

const VRAM_POOLS: { name: string; color: string; pct: number }[] = [
  { name: 'streamed textures', color: '#5B9CF0', pct: 28 },
  { name: 'texture objects', color: '#E58845', pct: 13 },
  { name: 'named by no pool', color: '#8E98A8', pct: 12 },
  { name: "heaps' free space", color: '#5A6370', pct: 8 },
  { name: 'title memory copies', color: '#4CC47E', pct: 6 },
  { name: 'geometry pieces', color: '#A67CEB', pct: 6 },
  { name: 'fed graphics heap', color: '#DDBB48', pct: 4 },
  { name: 'ray tracing', color: '#E45D73', pct: 3 },
  { name: 'bind scratch, tables', color: '#49C0C7', pct: 2 },
  { name: 'frame generation', color: '#D978BE', pct: 1 },
]

const PerfDeckPreview: React.FC = () => {
  const { t, config, values, hardware, setLaunchOption } = useLauncher()

  const plan = buildHardwarePlan(hardware)
  const startHidden = !config.launch.perfOverlay || config.launch.perfStartMode === 'off'
  const previewMode: 'simple' | 'full' = config.launch.perfStartMode === 'simple' ? 'simple' : 'full'
  const res = config.launch.resolution === 'default' ? plan.nativeRes : config.launch.resolution
  const scaleMode = effVal(values, 'upscaler_mode')
  const upscaler = effVal(values, 'upscaler')
  const fg = effVal(values, 'frame_generation')
  const fgGen = effVal(values, 'frame_generator')
  const reflex = effVal(values, 'reflex')
  const antiLag = effVal(values, 'anti_lag')
  const xell = effVal(values, 'intel_xell')
  const dims = computeRenderResolution(res, upscaler === 'off' ? 'quality' : scaleMode)

  const effectiveUpscaler =
    upscaler === 'default'
      ? plan.supportsDlss
        ? 'dlss'
        : plan.vendor === 'intel'
          ? 'xess'
          : 'fsr'
      : upscaler
  const effectiveFg =
    fgGen === 'default'
      ? plan.supportsDlss
        ? 'dlss'
        : plan.vendor === 'intel'
          ? 'xess'
          : 'fsr'
      : fgGen
  const modeLabel = formatUpscalerModeLabel(scaleMode)
  const presetTag =
    effectiveUpscaler === 'dlss'
      ? `NVIDIA DLSS 4 / Preset ${config.launch.dlssPreset === 'default' ? 'K' : config.launch.dlssPreset} (${modeLabel})`
      : effectiveUpscaler === 'xess'
        ? `Intel XeSS 3.0 (${modeLabel})`
        : effectiveUpscaler === 'fsr'
          ? `AMD FSR 3.1 (${modeLabel})`
          : 'Title TAAU (Native)'

  const fgLabel =
    fg === 'off' || fg === 'default'
      ? 'Off'
      : effectiveFg === 'dlss'
        ? `DLSS-G ${fg}${config.launch.useMfgUnlocker && (plan.rtxGen ?? 0) < 50 ? ' (MFG Unlocker)' : ''}`
        : effectiveFg === 'xess'
          ? `Intel XeFG ${fg}`
          : `AMD FSR FG ${fg}`

  const rtLabel = config.launch.rt === 'off' ? 'Off (Raster)' : 'DXR 1.1 / Hybrid'
  const latLabel =
    plan.vendor === 'nvidia'
      ? reflex === 'off'
        ? 'NVIDIA Reflex Off'
        : reflex === 'boost'
          ? 'NVIDIA Reflex Boost'
          : 'NVIDIA Reflex On'
      : plan.vendor === 'amd'
        ? antiLag === 'on'
          ? 'AMD Anti-Lag 2 On'
          : 'AMD Anti-Lag 2 Off'
        : plan.vendor === 'intel'
          ? xell === 'on'
            ? 'Intel XeLL On'
            : 'Intel XeLL Off'
          : 'Standard Sync'

  const seriesPill = config.launch.console === 'series-x' ? 'SERIES X' : 'SERIES S'
  const totalVram = plan.vramGiB > 0 ? plan.vramGiB : 12.0
  const budgetVram = +(totalVram * 0.93).toFixed(1)
  const activeFgMult = fg === 'off' || fg === 'default' ? null : Number.parseInt(fg, 10) || 2

  return (
    <div className="f9-stage" aria-label={t('F9 telemetry layout preview')}>
      <div className="f9-stage-bar">
        <div>
          <span className="section-overline">{t('In-Game F9 Telemetry Deck Preview')}</span>
          <div className="s-desc" style={{ marginTop: 2 }}>
            {startHidden
              ? t('Overlay starts Hidden. Toggle Simple Strip or Full Card below or press F9 in-game.')
              : t('Layout synced to your startup overlay setting: press F9 in-game to cycle.')}
          </div>
        </div>
        <div className="seg" role="group" aria-label={t('Overlay start mode')}>
          <button
            type="button"
            className={`seg-opt ${startHidden ? 'active' : ''}`}
            onClick={() => setLaunchOption('perfStartMode', 'off')}
          >
            {t('Hidden')}
          </button>
          <button
            type="button"
            className={`seg-opt ${!startHidden && previewMode === 'simple' ? 'active' : ''}`}
            onClick={() => setLaunchOption('perfStartMode', 'simple')}
          >
            {t('Simple Strip')}
          </button>
          <button
            type="button"
            className={`seg-opt ${!startHidden && previewMode === 'full' ? 'active' : ''}`}
            onClick={() => setLaunchOption('perfStartMode', 'full')}
          >
            {t('Full Card')}
          </button>
        </div>
      </div>

      <aside className="hud-deck" data-layout={previewMode} style={startHidden ? { opacity: 0.48 } : undefined}>
        {previewMode === 'simple' ? (
          <div className="simple-bar">
            <div className="simple-brand">
              <NyxieEmblem size={13} orangeAccent />
              <span className="brand-word" style={{ fontSize: 11.5 }}>NYXIE</span>
            </div>
            <div className="simple-metrics">
              <span className="simple-kv">
                <span className="k">FPS</span>
                <span className="v">
                  --{activeFgMult ? <span className="fg">({activeFgMult}x FG)</span> : null}
                </span>
              </span>
              <span className="simple-kv">
                <span className="k">Latency</span>
                <span className="v">-- ms</span>
              </span>
              <span className="simple-kv">
                <span className="k">Avg FPS</span>
                <span className="v">--</span>
              </span>
            </div>
          </div>
        ) : (
          <>
            <header className="deck-head">
              <div className="head-left">
                <NyxieEmblem size={14} orangeAccent />
                <span className="brand-word">NYXIE</span>
              </div>
              <span className="profile-pill">{seriesPill}</span>
            </header>

            <div className="deck-bays">
              <section className="bay">
                <div className="fps-hero">
                  <div className="fps-primary">
                    <span className="fps-big">--</span>
                    {activeFgMult && <span className="fps-fg-val">({activeFgMult}x)</span>}
                    <div className="fps-unit-col">
                      <span className="u">FPS</span>
                      <span className="ms">-- ms / frame</span>
                    </div>
                  </div>
                  <div className="fps-side-kpi">
                    <div className="mini-stat">
                      <span className="k">1% Low</span>
                      <span className="v">--</span>
                    </div>
                    <div className="mini-stat">
                      <span className="k">Jitter</span>
                      <span className="v">--</span>
                    </div>
                  </div>
                </div>

                <div className="scope-well">
                  <span className="scope-label-tl">33.3 ms</span>
                  <span className="scope-label-tr">live ring</span>
                  <svg viewBox="0 0 320 46" preserveAspectRatio="none" aria-hidden="true">
                    <line x1="0" y1="24" x2="320" y2="24" stroke="rgba(243,243,238,0.16)" strokeWidth="1" strokeDasharray="3 4" />
                    <path
                      d="M0 30 Q 45 27, 88 28 T 170 25 T 250 28 T 320 26 L 320 46 L 0 46 Z"
                      fill="rgba(68,196,125,0.12)"
                    />
                    <path
                      d="M0 30 Q 45 27, 88 28 T 170 25 T 250 28 T 320 26"
                      fill="none"
                      stroke="#44C47D"
                      strokeWidth="1.5"
                    />
                  </svg>
                </div>

                <div className="pct-grid">
                  <div className="pct-cell"><span className="k">1% Low</span><span className="v">--</span></div>
                  <div className="pct-cell"><span className="k">0.1%</span><span className="v">--</span></div>
                  <div className="pct-cell"><span className="k">P95</span><span className="v">--</span></div>
                  <div className="pct-cell"><span className="k">Max</span><span className="v">--</span></div>
                </div>
              </section>

              <section className="bay">
                <div className="hw-block">
                  <div className="hw-top">
                    <div style={{ minWidth: 0, display: 'flex', alignItems: 'baseline' }}>
                      <span className="hw-tag">GPU</span>
                      <span className="hw-model">{hardware?.gpu || plan.gpuShort}</span>
                    </div>
                    <span className="hw-pct">--%</span>
                  </div>
                  <div className="hw-metrics">
                    <div className="hw-m"><span className="k">Render</span><span className="v">--</span></div>
                    <div className="hw-m"><span className="k">Temp</span><span className="v">--</span></div>
                    <div className="hw-m"><span className="k">Power</span><span className="v">--</span></div>
                    <div className="hw-m"><span className="k">Clock</span><span className="v">--</span></div>
                  </div>
                </div>

                <div className="hw-block">
                  <div className="hw-top">
                    <div style={{ minWidth: 0, display: 'flex', alignItems: 'baseline' }}>
                      <span className="hw-tag">CPU</span>
                      <span className="hw-model">{hardware?.cpuName || 'CPU'}</span>
                    </div>
                    <span className="hw-pct" style={{ color: 'var(--sig-sage)' }}>--%</span>
                  </div>
                  <div className="hw-metrics">
                    <div className="hw-m"><span className="k">Thread</span><span className="v">--</span></div>
                    <div className="hw-m"><span className="k">Temp</span><span className="v">n/a</span></div>
                    <div className="hw-m"><span className="k">Power</span><span className="v">n/a</span></div>
                    <div className="hw-m"><span className="k">RAM</span><span className="v">{plan.ramGiB}G</span></div>
                  </div>
                </div>

                <div className="timing-box">
                  <div className="timing-head">
                    <span>PIPELINE BALANCE</span>
                    <span>DRAWS / BUS</span>
                  </div>
                  <div className="timing-rail">
                    <div className="cap-seg" style={{ width: '68%', background: 'var(--sig-orange)' }} />
                    <div className="cap-seg" style={{ width: '20%', background: 'var(--sig-steel)' }} />
                    <div className="cap-seg" style={{ width: '12%', background: 'var(--ink-dim2)' }} />
                  </div>
                </div>
              </section>

              <section className="bay">
                <div className="vram-head-row">
                  <span className="nums">-- / {budgetVram.toFixed(1)} / {totalVram.toFixed(1)} GB</span>
                  <span className="cap-legend">USED / BUDGET / TOTAL</span>
                </div>

                <div className="cap-rail">
                  {VRAM_POOLS.map(pool => (
                    <div key={pool.name} className="cap-seg" style={{ width: `${pool.pct}%`, background: pool.color }} />
                  ))}
                  <span className="dxgi-tick" style={{ left: '93%' }} />
                </div>

                <div className="pool-grid">
                  {VRAM_POOLS.map(pool => (
                    <div className="pool-item" key={pool.name}>
                      <div className="pool-item-top">
                        <span className="pool-name">
                          <span className="pool-dot" style={{ background: pool.color }} />
                          <span>{pool.name}</span>
                        </span>
                        <span className="pool-val">--</span>
                      </div>
                      <div className="cap-rail thin">
                        <div className="cap-seg" style={{ width: `${Math.min(100, pool.pct * 2.4)}%`, background: pool.color }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="vram-foot">
                  <span style={{ color: 'var(--ink-dim)' }}>SHARED SPILL: -- / {plan.ramGiB > 0 ? (plan.ramGiB * 0.5).toFixed(1) : '--'} GB</span>
                  <span style={{ color: 'var(--ink-dim2)' }}>TRACK = 100% VRAM</span>
                </div>
              </section>
            </div>

            <div className="deck-pipeline">
              <div className="pipe-item"><span className="k">Resolution</span><span className="v hi">{dims.rw}x{dims.rh} {'->'} {dims.ow}x{dims.oh}</span></div>
              <div className="pipe-item"><span className="k">Upscaler</span><span className="v ok">{presetTag}</span></div>
              <div className="pipe-item"><span className="k">Ray Tracing</span><span className="v ok">{rtLabel}</span></div>
              <div className="pipe-item"><span className="k">Frame Generation</span><span className="v ok">{fgLabel}</span></div>
              <div className="pipe-item"><span className="k">Latency</span><span className="v">{latLabel}</span></div>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

export const GameSettingsView: React.FC = () => {
  const {
    t,
    hardware,
    definitions,
    definitionsList,
    values,
    config,
    defaultLaunch,
    search,
    setSearch,
    settingsTab,
    setSettingsTab,
    applyRecommendedSetup,
    resetCategorySettings,
    resetAllSettings,
    reloadSettingsFromDisk,
    importIniText,
    totalModifiedCount,
  } = useLauncher()

  const fileRef = useRef<HTMLInputElement>(null)
  const plan = buildHardwarePlan(hardware)

  const validDefs = useMemo(
    () => definitionsList.filter(d => !IGNORED_INI_KEYS.has(d.key)),
    [definitionsList],
  )

  const launchModByCat = useMemo(() => {
    const counts = new Map<SettingsCategory, number>()
    for (const f of LAUNCH_FIELDS) {
      if (config.launch[f.key] !== defaultLaunch[f.key]) {
        counts.set(f.category, (counts.get(f.category) ?? 0) + 1)
      }
    }
    return counts
  }, [config.launch, defaultLaunch])

  const renderByIniKeys = (keys: readonly string[]) =>
    keys
      .map(k => definitions.get(k))
      .filter((d): d is NonNullable<typeof d> => d !== undefined && !IGNORED_INI_KEYS.has(d.key))
      .map(d => <TitleSettingRow key={d.key} def={d} />)

  const renderLaunchCategory = (cat: SettingsCategory, advancedOnly?: boolean) =>
    LAUNCH_FIELDS.filter(
      f => f.category === cat && (advancedOnly === undefined || Boolean(f.advanced) === advancedOnly),
    ).map(f => <LaunchSettingRow key={String(f.key)} field={f} />)

  const searchLower = search.trim().toLowerCase()
  const searchResults = useMemo(() => {
    if (!searchLower) return null
    const matchedDefs = validDefs.filter(
      d =>
        d.label.toLowerCase().includes(searchLower) ||
        d.description.toLowerCase().includes(searchLower) ||
        d.key.toLowerCase().includes(searchLower),
    )
    const matchedLaunch = LAUNCH_FIELDS.filter(
      f =>
        f.label.toLowerCase().includes(searchLower) ||
        f.desc.toLowerCase().includes(searchLower) ||
        String(f.key).toLowerCase().includes(searchLower),
    )
    return { matchedDefs, matchedLaunch }
  }, [searchLower, validDefs])

  const pendingTitleRecs: Values = {}
  const pendingLaunchRecs: Partial<LaunchOptions> = {}
  for (const k of [
    'upscaler',
    'upscaler_mode',
    'frame_generator',
    'frame_generation',
    'frame_rate',
    'texture_detail',
    plan.vendor === 'nvidia' ? 'reflex' : plan.supportsAntilag2 ? 'anti_lag' : 'intel_xell',
  ]) {
    if (!definitions.has(k)) continue
    const rec = getRecommendedSettingValue(k, plan, config.launch, values)
    if (rec) pendingTitleRecs[k] = rec.value
  }
  const cRec = getRecommendedSettingValue('console', plan, config.launch, values)
  if (cRec) pendingLaunchRecs.console = cRec.value
  const rRec = getRecommendedSettingValue('rt', plan, config.launch, values)
  if (rRec) pendingLaunchRecs.rt = rRec.value
  const dRec = getRecommendedSettingValue('dlssPreset', plan, config.launch, values)
  if (dRec) pendingLaunchRecs.dlssPreset = dRec.value
  const aRec = getRecommendedSettingValue('anisotropy', plan, config.launch, values)
  if (aRec) pendingLaunchRecs.anisotropy = aRec.value
  const wRec = getRecommendedSettingValue('subrenderWorkers', plan, config.launch, values)
  if (wRec) pendingLaunchRecs.subrenderWorkers = Number(wRec.value)
  const recDiffs = Object.keys(pendingTitleRecs).length + Object.keys(pendingLaunchRecs).length

  const activeCatMeta = SETTINGS_CATEGORIES.find(c => c.id === settingsTab) ?? SETTINGS_CATEGORIES[0]

  const renderAdvSection = (cat: string, count: number, children: React.ReactNode) => {
    if (!count) return null
    return (
      <div className="adv-drawer" key={`adv-${cat}`}>
        <div className="adv-head-static">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span className="section-overline">{t('Advanced')}</span>
            <span className="count-pill" style={{ marginLeft: 0 }}>{count}</span>
          </span>
        </div>
        <div className="adv-body open">{children}</div>
      </div>
    )
  }

  let rightPane: React.ReactNode
  if (searchResults) {
    const totalFound = searchResults.matchedDefs.length + searchResults.matchedLaunch.length
    rightPane = (
      <>
        <div className="section-bar">
          <span className="section-overline">{t('Search results for "{0}"', search)}</span>
          <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
            {totalFound} {t('found')}
          </span>
        </div>
        <div className="rows-box">
          {totalFound > 0 ? (
            <>
              {searchResults.matchedDefs.map(d => <TitleSettingRow key={d.key} def={d} />)}
              {searchResults.matchedLaunch.map(f => <LaunchSettingRow key={String(f.key)} field={f} />)}
            </>
          ) : (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.80rem' }}>
              {t('No matching settings found.')}{' '}
              <button type="button" className="link-btn" onClick={() => setSearch('')}>
                {t('Clear search')}
              </button>
            </div>
          )}
        </div>
      </>
    )
  } else if (settingsTab === 'picture') {
    const primaryIni = renderByIniKeys(PICTURE_PRIMARY_INI_KEYS)
    const primaryLaunch = renderLaunchCategory('picture', false)
    const advLaunch = renderLaunchCategory('picture', true)
    const advIni = renderByIniKeys(PICTURE_ADVANCED_INI_KEYS)
    rightPane = (
      <>
        <div className="callout-banner">
          {config.launch.console === 'series-x'
            ? t('Series X profile active (full console fidelity and extended draw pools). Monitor VRAM on GPUs under 10 GB.')
            : t('Series S profile active (conservative VRAM target). Switch to Series X for heavier asset pools.')}
        </div>
        <div className="rows-box">
          {primaryIni}
          {primaryLaunch}
        </div>
        {renderAdvSection(
          'picture',
          advLaunch.length + advIni.length,
          <>
            {advLaunch}
            {advIni}
          </>,
        )}
      </>
    )
  } else if (settingsTab === 'upscaling') {
    const primaryIni = renderByIniKeys(UPSCALING_PRIMARY_INI_KEYS)
    const advLaunch = renderLaunchCategory('upscaling', true)
    rightPane = (
      <>
        <div className="callout-banner">
          {t('Detected GPU')}: <strong>{plan.gpuShort}</strong> ({plan.vendorLabel}). {t('Incompatible vendor options are disabled automatically.')}
        </div>
        <div className="rows-box">{primaryIni}</div>
        {renderAdvSection('upscaling', advLaunch.length, advLaunch)}
      </>
    )
  } else if (settingsTab === 'raytracing') {
    const rtLaunch = renderLaunchCategory('raytracing')
    const rrIni = renderByIniKeys(['ray_reconstruction'])
    const advRt = validDefs
      .filter(d => d.advanced && RT_INI_KEYS.has(d.key) && d.key !== 'ray_reconstruction')
      .map(d => <TitleSettingRow key={d.key} def={d} />)
    rightPane = (
      <>
        <div className={`callout-banner ${config.launch.rt === 'off' ? 'warn' : ''}`}>
          {config.launch.rt === 'off'
            ? t('Hardware Ray Tracing is Off. Ray Reconstruction, DXR BVH acceleration, and denoiser controls are disabled.')
            : t('Hardware DXR enabled. Core RT controls are active below; expand Advanced for per-pass engine tiers.')}
        </div>
        <div className="rows-box">
          {rtLaunch}
          {rrIni}
        </div>
        {renderAdvSection('raytracing', advRt.length, advRt)}
      </>
    )
  } else if (settingsTab === 'quality') {
    const primaryPost = renderByIniKeys(QUALITY_POSTFX_INI_KEYS)
    const groupedBlocks = ADVANCED_GROUP_ORDER.map(groupName => {
      const items = validDefs.filter(
        d => d.advanced && !RT_INI_KEYS.has(d.key) && classifyAdvancedGroup(d.key) === groupName,
      )
      if (!items.length) return null
      return (
        <div key={groupName}>
          <div className="section-bar" style={{ marginTop: 12 }}>
            <span className="section-overline">{t(groupName)} ({items.length})</span>
          </div>
          <div className="rows-box">
            {items.map(d => <TitleSettingRow key={d.key} def={d} />)}
          </div>
        </div>
      )
    })
    const advCount = groupedBlocks.filter(Boolean).length
    rightPane = (
      <>
        <div className="rows-box">{primaryPost}</div>
        {renderAdvSection('quality', advCount, <div style={{ padding: '0 12px 12px' }}>{groupedBlocks}</div>)}
      </>
    )
  } else if (settingsTab === 'perfpanel') {
    const launchPerf = renderLaunchCategory('perfpanel')
    const iniPerf = renderByIniKeys(PERF_PANEL_INI_KEYS)
    rightPane = (
      <>
        <PerfDeckPreview />
        <div className="rows-box">
          {launchPerf}
          {iniPerf}
        </div>
      </>
    )
  } else if (settingsTab === 'controls') {
    const ctrlLaunch = renderLaunchCategory('controls')
    rightPane = (
      <KeybindsSection
        fieldsRenderedBelow={
          <div style={{ marginTop: 6 }}>
            <div className="section-bar">
              <span className="section-overline">{t('PlayStation DualSense & Haptics')}</span>
            </div>
            <div className="rows-box">{ctrlLaunch}</div>
          </div>
        }
      />
    )
  } else {
    const primary = renderLaunchCategory(settingsTab, false)
    const adv = renderLaunchCategory(settingsTab, true)
    rightPane = (
      <>
        <div className="rows-box">{primary}</div>
        {renderAdvSection(settingsTab, adv.length, adv)}
      </>
    )
  }

  return (
    <div id="panel-gamesettings" className="panel-pad">
      <input
        ref={fileRef}
        type="file"
        accept=".ini,.txt,text/plain"
        hidden
        onChange={async e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            importIniText(await f.text())
          } catch {
            // ignore file read failure
          }
        }}
      />

      <div className="profile-band">
        <div className="hw-detect-strip">
          <div className="hw-detect-specs">
            <span className="status-chip ok" style={{ height: 20, fontSize: '0.66rem' }}>
              <span className="dot" />
              <span>{t('Auto-Detected')}</span>
            </span>
            <span style={{ color: 'var(--ink)' }}>
              {hardware?.gpu || plan.gpuShort} ({plan.gpuArch} / {plan.vramGiB} GiB)
            </span>
            <span className="sep">/</span>
            <span>
              {hardware?.cpuName || 'CPU'} ({plan.physicalCores}C/{plan.cores}T / {plan.cpuCacheSummary})
            </span>
            <span className="sep">/</span>
            <span>{plan.ramGiB} GiB RAM</span>
            <span className="sep">/</span>
            <span>{plan.monitorText}</span>
          </div>
        </div>
        <div className="profile-diff-bar">
          <span style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
            {t(plan.advisoryNote)}
          </span>
        </div>
      </div>

      <div className="gs-toolbar">
        <div className="gs-toolbar-left">
          <span className={`status-chip ${totalModifiedCount > 0 ? 'warn' : 'ok'}`}>
            <span className="dot" />
            <span>{t('Modified: {0}', totalModifiedCount)}</span>
          </span>
          <span className={`status-chip ${recDiffs > 0 ? 'warn' : 'ok'}`}>
            <span className="dot" />
            <span>
              {recDiffs > 0
                ? t('{0} settings differ from hardware advisory', recDiffs)
                : t('Matches {0} recommendation', plan.gpuShort)}
            </span>
          </span>
        </div>
        <div className="gs-toolbar-right">
          {recDiffs > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => applyRecommendedSetup(pendingTitleRecs, pendingLaunchRecs)}
            >
              {t('Apply Recommended ({0})', recDiffs)}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reloadSettingsFromDisk()}>
            {t('Reload INI')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
            {t('Import INI...')}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={totalModifiedCount === 0}
            onClick={() => void resetAllSettings()}
          >
            {t('Reset Console Defaults')}
          </button>
        </div>
      </div>

      <div className="gs-grid">
        <nav className="gs-subrail" aria-label={t('Setting categories')}>
          {SETTINGS_CATEGORIES.map(c => {
            const cnt = launchModByCat.get(c.id) ?? 0
            const act = !searchResults && settingsTab === c.id
            return (
              <button
                key={c.id}
                type="button"
                className={`gs-cat-btn ${act ? 'active' : ''}`}
                aria-current={act ? 'true' : undefined}
                onClick={() => {
                  setSearch('')
                  setSettingsTab(c.id)
                }}
              >
                <Icon name={c.icon} />
                <span>{t(c.label)}</span>
                {cnt > 0 && <span className="count-pill warn">{cnt}</span>}
              </button>
            )
          })}
          {!searchResults && (
            <div className="gs-reset-cat">
              <button
                type="button"
                className="link-btn"
                style={{ color: 'var(--ink-muted)', fontSize: '0.74rem' }}
                onClick={() => void resetCategorySettings(activeCatMeta.id)}
              >
                {t('Reset {0}', t(activeCatMeta.label))}
              </button>
            </div>
          )}
        </nav>

        <div style={{ minWidth: 0 }}>{rightPane}</div>
      </div>
    </div>
  )
}
