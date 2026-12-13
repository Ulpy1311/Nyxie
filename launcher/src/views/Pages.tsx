import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLauncher } from '../store/LauncherContext'
import { buildHardwarePlan, formatBytes } from '../lib/calc'
import { backendText } from '../backend-text'
import { ipcOpenLink, pickDirectory, pickMultipleFiles } from '../lib/tauri'
import { Icon } from '../components/Icons'

const PsoMatrixCanvas: React.FC<{ ratio: number; compiling: boolean }> = ({ ratio, compiling }) => {
  const ref = useRef<HTMLCanvasElement>(null)
  const pct = Math.round(ratio * 100)

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = c.clientWidth || 640
      const h = c.clientHeight || 136
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const cols = 48
      const rows = 8
      const gap = 3
      const cw = (w - gap * (cols - 1)) / cols
      const ch = (h - gap * (rows - 1)) / rows
      const total = cols * rows
      const filled = Math.floor((pct / 100) * total)
      for (let i = 0; i < total; i++) {
        const x = (i % cols) * (cw + gap)
        const y = Math.floor(i / cols) * (ch + gap)
        const hash = Math.imul(i + 1, 2654435761) >>> 0
        const hv = hash % 100
        if (i < filled) {
          if (i >= filled - 4 && compiling) ctx.fillStyle = '#E5A93B'
          else if (hv < 22) ctx.fillStyle = 'rgba(16, 185, 129, 0.85)'
          else if (hv < 68) ctx.fillStyle = 'rgba(16, 185, 129, 0.38)'
          else ctx.fillStyle = 'rgba(16, 185, 129, 0.18)'
        } else {
          ctx.fillStyle = '#14191C'
        }
        ctx.fillRect(x, y, cw, ch)
      }
    }
    draw()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null
    ro?.observe(c)
    return () => ro?.disconnect()
  }, [pct, compiling])

  return <canvas ref={ref} className="pso-canvas" aria-label={`PSO matrix ${pct}% compiled`} />
}

export const PcSetupView: React.FC = () => {
  const {
    t,
    config,
    setupChecks,
    setupLoading,
    setupBusy,
    setupResults,
    saveSources,
    refreshSetup,
    runSetupFix,
    runAllSetupFixes,
    browseExtraSaves,
    importSaveFrom,
  } = useLauncher()

  const fixable = setupChecks.filter(c => c.fix && !['gpu', 'driver', 'shaders'].includes(c.id))
  const warns = setupChecks.filter(c => c.status === 'bad' || c.status === 'warn').length

  return (
    <div id="panel-pcsetup" className="panel-pad">
      <div className="s-row" style={{ border: '1px solid var(--hairline)', background: 'var(--surface-1)', marginBottom: 12 }}>
        <div className="s-info">
          <div className="s-label">
            <span>{t('PC Environment Verification')}</span>
            <span className={`status-chip ${warns > 0 ? 'warn' : 'ok'}`}>
              <span className="dot" />
              <span>{warns > 0 ? t('{0} items need attention', warns) : t('All checks OK')}</span>
            </span>
          </div>
          <div className="s-desc">
            {t('Checks Windows virtual memory, driver shader heap, DLL dependencies, and competing hooks.')}
          </div>
        </div>
        <div className="s-ctrl">
          <button type="button" className="btn btn-ghost btn-sm" disabled={setupLoading} onClick={() => void refreshSetup()}>
            <Icon name="refresh" size={13} />
            <span>{t('Recheck')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!fixable.length || Boolean(setupBusy) || setupLoading}
            onClick={() => void runAllSetupFixes()}
          >
            <Icon name="check" size={13} />
            <span>{fixable.length ? t('Apply missing fixes ({0})', fixable.length) : t('No automatic fixes')}</span>
          </button>
        </div>
      </div>

      <div className="rows-box" style={{ marginBottom: 18 }}>
        {setupLoading && setupChecks.length === 0 ? (
          <div className="empty-state">{t('Scanning system configuration...')}</div>
        ) : (
          setupChecks.map(ch => {
            const busy = setupBusy === ch.id
            const resultNote = setupResults[ch.id]
            return (
              <div className="s-row" key={ch.id}>
                <div className="s-info">
                  <div className="s-label">
                    <span className={`dot-live ${ch.status === 'ok' ? '' : ch.status === 'bad' ? 'bad' : 'warn'}`} />
                    <span>{t(ch.title)}</span>
                    <span
                      className={`status-chip ${ch.status === 'ok' ? 'ok' : ch.status === 'bad' ? 'bad' : 'warn'}`}
                      style={{ height: 19, fontSize: '0.64rem' }}
                    >
                      {ch.status === 'ok' ? t('OK') : t('Review')}
                    </span>
                  </div>
                  <div className="s-desc">{backendText(ch.detail)}</div>
                  {resultNote && <div className="s-note">{backendText(resultNote)}</div>}
                </div>
                <div className="s-ctrl">
                  {ch.fix && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy || Boolean(setupBusy)}
                      onClick={() => {
                        if (ch.id === 'gpu') void ipcOpenLink('larpcity-releases')
                        else if (ch.id === 'driver') void ipcOpenLink('nvidia-driver')
                        else void runSetupFix(ch.id)
                      }}
                    >
                      {busy ? t('Applying...') : t(ch.fix)}
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="section-bar">
        <span className="section-overline">{t('Save Game Importer')}</span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={async () => {
            const folder = await pickDirectory(t('Select external GTA VI or LarpCity folder'))
            if (folder) await browseExtraSaves(folder)
          }}
        >
          <Icon name="folder" size={13} />
          <span>{t('Browse Folder')}</span>
        </button>
      </div>
      <div className="rows-box">
        {saveSources.length === 0 ? (
          <div className="empty-state">
            {t('Import existing story saves into {0}. Current Nyxie saves are backed up automatically first.', config.paths.dataDir || 'data\\')}
          </div>
        ) : (
          saveSources.map(src => (
            <div className="s-row" key={src.dataDir}>
              <div className="s-info">
                <div className="s-label"><span>{src.label}</span></div>
                <div className="s-desc mono" style={{ fontSize: '0.71rem' }}>
                  {src.dataDir} ({src.slots} {t('slots')})
                </div>
                {setupResults[`saves:${src.dataDir}`] && (
                  <div className="s-note">{backendText(setupResults[`saves:${src.dataDir}`])}</div>
                )}
              </div>
              <div className="s-ctrl">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={setupBusy === 'saves'}
                  onClick={() => void importSaveFrom(src.dataDir)}
                >
                  {t('Import Saves')}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

export const RuntimesView: React.FC = () => {
  const {
    t,
    config,
    packages,
    runtimeLoading,
    runtimeBusy,
    runtimeProgress,
    refreshRuntimes,
    installRuntime,
    importRuntime,
    copyText,
  } = useLauncher()

  const verifiedCount = packages.filter(p => p.status === 'Verified').length
  const missingCount = packages.filter(p => p.status !== 'Verified').length
  const rootDir = config.paths.larpExe.replace(/[\\/][^\\/]+$/, '')

  return (
    <div id="panel-runtimes" className="panel-pad">
      <div className="s-row" style={{ border: '1px solid var(--hairline)', background: 'var(--surface-1)', marginBottom: 12 }}>
        <div className="s-info">
          <div className="s-label">
            <span>{t('Verified Runtimes & Upscaler DLLs')}</span>
            <span className={`status-chip ${packages.length > 0 && missingCount === 0 ? 'ok' : 'warn'}`}>
              <span className="dot" />
              <span>{t('{0}/{1} Verified', verifiedCount, packages.length)}</span>
            </span>
          </div>
          <div className="s-desc mono" style={{ fontSize: '0.71rem' }}>
            {rootDir || t('Configure nyxie.exe path in Settings to verify DLL digests.')}
          </div>
        </div>
        <div className="s-ctrl">
          <button type="button" className="btn btn-ghost btn-sm" disabled={runtimeLoading} onClick={() => void refreshRuntimes()}>
            <Icon name="refresh" size={13} />
            <span>{t('Recheck')}</span>
          </button>
          {rootDir && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyText(rootDir, t('Copied runtime directory path.'))}
            >
              {t('Copy path')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!config.paths.larpExe || missingCount === 0 || runtimeBusy}
            onClick={() => void installRuntime(null)}
          >
            <Icon name="download" size={13} />
            <span>{missingCount > 0 ? t('Repair / Install Missing ({0})', missingCount) : t('All Runtimes Verified')}</span>
          </button>
        </div>
      </div>

      <div className="rows-box">
        {packages.length === 0 ? (
          <div className="empty-state">
            {runtimeLoading
              ? t('Verifying local SHA-256 digests...')
              : t('Select nyxie.exe in Settings to inspect local runtime DLLs.')}
          </div>
        ) : (
          packages.map(pkg => {
            const activeDl = runtimeBusy && runtimeProgress?.id === pkg.id
            const pct =
              activeDl && runtimeProgress?.total
                ? Math.round((runtimeProgress.bytes / runtimeProgress.total) * 100)
                : null
            return (
              <div className="s-row" key={pkg.id}>
                <div className="s-info">
                  <div className="s-label">
                    <span className={`dot-live ${activeDl ? 'warn' : pkg.status === 'Verified' ? '' : 'warn'}`} />
                    <span>{t(pkg.title)}</span>
                    <span className="status-chip" style={{ height: 19, fontSize: '0.64rem' }}>
                      {pkg.folder ? `${pkg.folder}\\` : '.\\'}
                    </span>
                  </div>
                  <div className="s-desc">{t(pkg.detail)}</div>
                  {pkg.missing.length > 0 && <div className="s-note warn">{t('Missing: {0}', pkg.missing.join(', '))}</div>}
                  {pkg.mismatched.length > 0 && <div className="s-note warn">{t('SHA-256 differs: {0}', pkg.mismatched.join(', '))}</div>}
                  {activeDl && runtimeProgress && (
                    <div style={{ marginTop: 6 }}>
                      <div className="prog-rail"><div className="prog-fill" style={{ width: `${pct ?? 45}%` }} /></div>
                      <div className="s-note">{runtimeProgress.message}</div>
                    </div>
                  )}
                </div>
                <div className="s-ctrl">
                  <span className={`status-chip ${pkg.status === 'Verified' ? 'ok' : 'warn'}`}>
                    <span className="dot" />
                    <span>{activeDl ? t('Updating...') : t(pkg.status)}</span>
                  </span>
                  {pkg.status !== 'Verified' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!config.paths.larpExe || runtimeBusy}
                      onClick={() => void installRuntime(pkg.id)}
                    >
                      {pkg.status === 'Installed' ? t('Repair') : t('Install')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={!config.paths.larpExe || runtimeBusy}
                    onClick={async () => {
                      const files = await pickMultipleFiles(t('Import local DLL / archive'), ['dll', 'zip', 'nupkg', 'txt'])
                      if (files.length) await importRuntime(pkg.id, files)
                    }}
                  >
                    {t('Import')}
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export const WarmupView: React.FC = () => {
  const {
    t,
    config,
    hardware,
    process,
    starting,
    ready,
    startProcess,
    stopProcess,
    cacheTelemetry,
    shaderStats,
    packages,
    logs,
    setTab,
    setLibraryView,
  } = useLauncher()

  const plan = buildHardwarePlan(hardware)
  const rtOn = config.launch.rt !== 'off'
  const isWarming = Boolean(process?.active && process.kind === 'shaders')
  const done = process?.done ?? shaderStats.translated
  const total = process?.total ?? shaderStats.total
  const ratio =
    isWarming && done != null && total != null && total > 0
      ? Math.min(1, done / total)
      : cacheTelemetry && cacheTelemetry.shaderBlobsCount > 0
        ? 1
        : 0
  const pct = Math.round(ratio * 100)
  const verifiedPkgs = packages.filter(p => p.status === 'Verified').length
  const totalPkgs = packages.length || 9

  const shaderLogs = logs.filter(l => l.category === 'shaders').slice(-8)

  const stages = [
    {
      num: '01',
      title: 'Hardware & Driver Probe',
      desc: `${plan.gpuShort} / ${plan.vramGiB} GB VRAM / ${plan.cores} threads`,
      status: hardware?.gpu ? 'Verified' : 'Queued',
      cls: hardware?.gpu ? 'done' : '',
      chipCls: hardware?.gpu ? 'ok' : '',
    },
    {
      num: '02',
      title: 'DXIL Shader Replacements',
      desc: t('{0} active replacement packs in shader-replace/', cacheTelemetry?.shaderReplacePacks ?? 0),
      status: (cacheTelemetry?.shaderReplacePacks ?? 0) > 0 ? 'Verified' : 'Queued',
      cls: (cacheTelemetry?.shaderReplacePacks ?? 0) > 0 ? 'done' : '',
      chipCls: (cacheTelemetry?.shaderReplacePacks ?? 0) > 0 ? 'ok' : '',
    },
    {
      num: '03',
      title: 'Compute, Mesh & Graphics PSOs',
      desc: t('Compiles D3D12 pipelines off-thread using {0} workers', config.launch.subrenderWorkers),
      status: isWarming ? 'Running...' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'Cached' : 'Queued',
      cls: isWarming ? 'active' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'done' : '',
      chipCls: isWarming ? 'warn' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'ok' : '',
    },
    {
      num: '04',
      title: 'DXR 1.1 Ray-Tracing PSOs',
      desc: rtOn
        ? t('Pre-warms BVH traversal and ray-traced lighting/reflection pipelines')
        : t('Hardware Ray Tracing is Off: stage skipped automatically'),
      status: !rtOn ? 'Skipped' : isWarming ? 'Active' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'Cached' : 'Enabled',
      cls: !rtOn ? 'skipped' : isWarming ? 'active' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'done' : '',
      chipCls: !rtOn ? '' : isWarming ? 'warn' : (cacheTelemetry?.createdPipelinesBytes ?? 0) > 0 ? 'ok' : '',
    },
    {
      num: '05',
      title: 'Portable Cache Persistence',
      desc: t('Stores binary shaders & PSOs in cacheDir without modifying game files'),
      status: (cacheTelemetry?.shaderBlobsCount ?? 0) > 0 ? 'Persisted' : 'Pending',
      cls: (cacheTelemetry?.shaderBlobsCount ?? 0) > 0 ? 'done' : '',
      chipCls: (cacheTelemetry?.shaderBlobsCount ?? 0) > 0 ? 'ok' : 'warn',
    },
  ]

  return (
    <div id="panel-warmup" className="panel-pad">
      <div className="view-header">
        <div>
          <h2>{t('Shader Warm-up & Pre-Plan')}</h2>
          <p>{config.paths.cacheDir || t('Set cache folder in Settings.')}</p>
        </div>
        <div className="view-header-actions">
          <span className={`status-chip ${isWarming ? 'warn' : 'ok'}`}>
            <span className="dot" />
            <span>{isWarming ? `${t('Compiling')} ${pct}%` : t('Cache Ready')}</span>
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setTab('Library')
              setLibraryView('logs')
            }}
          >
            {t('Open full logs')}
          </button>
          {isWarming ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void stopProcess()}>
              {t('Cancel')}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!ready || starting || Boolean(process?.active)}
              onClick={() => void startProcess('shaders')}
            >
              {t('Prepare Shaders')}
            </button>
          )}
        </div>
      </div>

      <div className="metric-ribbon" style={{ marginBottom: 16 }}>
        <div className="metric-cell">
          <span className="metric-k">{t('Cached Shaders')}</span>
          <span className="metric-v mono">{cacheTelemetry ? cacheTelemetry.shaderBlobsCount.toLocaleString() : '--'}</span>
          <span className="metric-s">{cacheTelemetry?.shaderReplacePacks ?? 0} DXIL packs</span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">{t('D3D12 Pipelines')}</span>
          <span className="metric-v mono">
            {cacheTelemetry?.createdPipelinesBytes != null ? formatBytes(cacheTelemetry.createdPipelinesBytes) : '--'}
          </span>
          <span className="metric-s">host-pipelines.bin</span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">{t('Detected GPU')}</span>
          <span className="metric-v">{plan.gpuShort} ({plan.vendorLabel})</span>
          <span className="metric-s">{plan.vramGiB} GiB VRAM</span>
        </div>
        <div className="metric-cell">
          <span className="metric-k">{t('Worker Threads')}</span>
          <span className="metric-v mono">{config.launch.subrenderWorkers}W / {plan.cores}T</span>
          <span className="metric-s">{done != null && total != null ? `${done}/${total}` : t('Idle')}</span>
        </div>
      </div>

      <div className="preplan-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div className="section-bar">
              <span className="section-overline">{t('Execution Pre-Plan')}</span>
              <span className="mono" style={{ fontSize: '0.70rem', color: 'var(--ink-muted)' }}>
                {rtOn ? t('5 Stages') : t('4 Active / 1 Skipped')}
              </span>
            </div>
            <div className="rows-box">
              {stages.map(st => (
                <div key={st.num} className={`preplan-step ${st.cls}`}>
                  <div className="preplan-step-left">
                    <span className="preplan-num">{st.num}</span>
                    <div>
                      <div className="preplan-title">{t(st.title)}</div>
                      <div className="preplan-desc">{st.desc}</div>
                    </div>
                  </div>
                  <span className={`status-chip ${st.chipCls}`} style={{ height: 19, fontSize: '0.64rem' }}>
                    {t(st.status)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="pso-canvas-wrap">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span className="section-overline">{t('PSO Coverage Matrix')}</span>
              <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink)' }}>{pct}%</span>
            </div>
            <PsoMatrixCanvas ratio={ratio} compiling={isWarming} />
            <div className="prog-rail">
              <div className="prog-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="side-card">
            <div className="side-card-head">
              <span className="section-overline">{t('Runtime Cache Isolation')}</span>
            </div>
            <div className="side-card-body">
              <div className="kv-line"><span>{t('Active Runtimes')}</span><strong>{verifiedPkgs} / {totalPkgs}</strong></div>
              <div className="kv-line"><span>{t('Async Compute / FP16')}</span><strong>{config.launch.asyncCompute ? t('On') : t('Off')} / {config.launch.f16Native ? t('On') : t('Off')}</strong></div>
              <div className="kv-line"><span>{t('Game Folder')}</span><strong style={{ color: 'var(--emerald-bright)' }}>{t('Read-Only')}</strong></div>
            </div>
          </div>

          <div className="side-card">
            <div className="side-card-head">
              <span className="section-overline">{t('Recent Shader Compiler Output')}</span>
            </div>
            <div className="log-terminal" style={{ minHeight: 110, maxHeight: 155, border: 0 }}>
              {shaderLogs.length > 0 ? (
                shaderLogs.map((l, idx) => (
                  <div className="log-line" key={idx}>
                    <span className="log-ts">{l.timestamp}</span>
                    <span className="log-msg">{l.text}</span>
                  </div>
                ))
              ) : (
                <div style={{ color: 'var(--ink-muted)' }}>{t('No shader compiler output recorded yet in this session.')}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export const ModsView: React.FC = () => {
  const {
    t,
    config,
    setLaunchOption,
    modsState,
    modsLoading,
    modBusyFile,
    refreshMods,
    toggleMod,
    openModsFolder,
    openUltrawideIni,
  } = useLauncher()

  const list = modsState?.mods ?? []
  const enabledCount = list.filter(m => m.enabled).length

  return (
    <div id="panel-mods" className="panel-pad">
      <div className="view-header">
        <div>
          <h2>{t('ASI & DLL Plugins')}</h2>
          <p className="mono">{modsState?.folder || t('Mods folder beside nyxie.exe')}</p>
        </div>
        <div className="view-header-actions">
          <span className="status-chip ok">
            <span className="dot" />
            <span>{t('{0} / {1} Enabled', enabledCount, list.length)}</span>
          </span>
          <button type="button" className="btn btn-sm btn-ghost" disabled={modsLoading} onClick={() => void refreshMods()}>
            <Icon name="refresh" size={13} />
            <span>{t('Recheck')}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void openModsFolder()}>
            <Icon name="folder" size={13} />
            <span>{t('Open Mods Folder')}</span>
          </button>
          {modsState?.ultrawideIniExists && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void openUltrawideIni()}>
              {t('Edit VI-Ultrawide.ini')}
            </button>
          )}
        </div>
      </div>

      <div className="rows-box" style={{ marginBottom: 12 }}>
        <div className="s-row">
          <div className="s-info">
            <div className="s-label"><span>{t('Enable community plugin loader')}</span></div>
            <div className="s-desc">{t('Loads enabled .asi and plugin .dll files beside nyxie.exe at game startup.')}</div>
          </div>
          <div className="s-ctrl">
            <button
              type="button"
              role="switch"
              aria-checked={config.launch.modsEnabled}
              aria-label={t('Enable community plugin loader')}
              className={`sw ${config.launch.modsEnabled ? 'on' : ''}`}
              onClick={() => setLaunchOption('modsEnabled', !config.launch.modsEnabled)}
            />
          </div>
        </div>
      </div>

      <div className="rows-box">
        {modsLoading && !modsState ? (
          <div className="empty-state">{t('Scanning mods folder...')}</div>
        ) : list.length === 0 ? (
          <div className="empty-state">
            {modsState?.folderExists
              ? t('No .asi or .dll plugins found in {0}. Drop plugins there and click Recheck.', modsState.folder)
              : t('No mods installed yet. Place community .asi plugins inside the mods folder when needed.')}
          </div>
        ) : (
          list.map(mod => (
            <div className="s-row" key={mod.fileName}>
              <div className="s-info">
                <div className="s-label">
                  <span className={`dot-live ${mod.enabled ? '' : 'hollow'}`} />
                  <span>{mod.displayName}</span>
                  <span className="status-chip" style={{ height: 19, fontSize: '0.64rem' }}>{mod.kind}</span>
                </div>
                <div className="s-desc mono" style={{ fontSize: '0.70rem' }}>
                  {mod.fileName} / {formatBytes(mod.sizeBytes)}
                </div>
              </div>
              <div className="s-ctrl">
                <button
                  type="button"
                  role="switch"
                  aria-checked={mod.enabled}
                  aria-label={mod.displayName}
                  disabled={modBusyFile === mod.fileName}
                  className={`sw ${mod.enabled ? 'on' : ''}`}
                  onClick={() => void toggleMod(mod.fileName, !mod.enabled)}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

export const LogsView: React.FC = () => {
  const { t, logs, clearLogs, openLogsFolder, copyText } = useLauncher()
  const [filter, setFilter] = useState<'all' | 'game' | 'shaders' | 'launcher' | 'err'>('all')
  const [autoScroll, setAutoScroll] = useState(true)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const filtered = useMemo(
    () => (filter === 'all' ? logs : logs.filter(l => l.category === filter)),
    [filter, logs],
  )

  useEffect(() => {
    const el = containerRef.current
    if (el && autoScroll) el.scrollTop = el.scrollHeight
  }, [filtered.length, autoScroll, filter])

  return (
    <div id="panel-logs" className="panel-pad logs-shell">
      <div className="gs-toolbar" style={{ marginBottom: 0 }}>
        <div className="seg" role="tablist" aria-label={t('Log filter')}>
          {[
            { id: 'all', l: 'All' },
            { id: 'game', l: 'Game' },
            { id: 'shaders', l: 'Shaders' },
            { id: 'launcher', l: 'Launcher' },
            { id: 'err', l: 'Errors' },
          ].map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={`seg-opt ${filter === item.id ? 'active' : ''}`}
              onClick={() => setFilter(item.id as typeof filter)}
            >
              {t(item.l)}
            </button>
          ))}
        </div>

        <div className="gs-toolbar-right">
          <button
            type="button"
            className={`btn btn-sm ${autoScroll ? 'btn-primary' : 'btn-ghost'}`}
            aria-pressed={autoScroll}
            onClick={() => setAutoScroll(v => !v)}
          >
            {t('Auto-scroll')}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              copyText(
                filtered.map(l => `[${l.timestamp}] [${l.category.toUpperCase()}] ${l.text}`).join('\n') || '(empty)',
                t('Copied {0} log lines.', filtered.length),
              )
            }
          >
            {t('Copy')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearLogs}>
            {t('Clear')}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void openLogsFolder()}>
            <Icon name="folder" size={13} />
            <span>{t('Open Logs Folder')}</span>
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="log-terminal"
        role="log"
        onScroll={() => {
          const el = containerRef.current
          if (el && autoScroll && el.scrollTop + el.clientHeight < el.scrollHeight - 24) {
            setAutoScroll(false)
          }
        }}
      >
        {filtered.length === 0 ? (
          <div className="empty-state">{t('No log output recorded yet. Start the game or prepare shaders.')}</div>
        ) : (
          filtered.map((l, idx) => (
            <div key={idx} className="log-line">
              <span className="log-ts">{l.timestamp}</span>
              <span className={`log-tag ${l.category === 'err' ? 'err' : l.category === 'shaders' ? 'warn' : ''}`}>
                [{l.category}]
              </span>
              <span className="log-msg">{l.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
