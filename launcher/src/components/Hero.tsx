import React, { useEffect, useState } from 'react'
import { useLauncher } from '../store/LauncherContext'
import { buildHardwarePlan, computeRenderResolution, formatBytes, formatDuration } from '../lib/calc'
import { effVal } from '../lib/settingsLogic'
import { Icon, PlayGlyph, StopGlyph } from './Icons'
import { ShaderCanvas } from './ShaderCanvas'

export const Hero: React.FC = () => {
  const {
    t,
    heroArtworkSrc,
    heroShader,
    ready,
    config,
    hardware,
    values,
    process,
    starting,
    stopping,
    startProcess,
    stopProcess,
    cacheTelemetry,
    shaderStats,
    setLibraryView,
    setSettingsTab,
    copyText,
  } = useLauncher()

  const [sessionStart, setSessionStart] = useState<number | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)

  const isRunning = Boolean(process?.active)
  const isWarming = isRunning && process?.kind === 'shaders'
  const isPlaying = isRunning && process?.kind === 'play'
  const busy = starting || isRunning

  useEffect(() => {
    if (isPlaying && sessionStart === null) {
      setSessionStart(Date.now())
    } else if (!isPlaying && sessionStart !== null) {
      setSessionStart(null)
      setElapsedSec(0)
    }
  }, [isPlaying, sessionStart])

  useEffect(() => {
    if (sessionStart === null) return
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - sessionStart) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [sessionStart])

  const plan = buildHardwarePlan(hardware)
  const res = config.launch.resolution === 'default' ? plan.nativeRes : config.launch.resolution
  const scaleMode = effVal(values, 'upscaler_mode')
  const upscaler = effVal(values, 'upscaler')
  const fgMult = effVal(values, 'frame_generation')
  const fgGen = effVal(values, 'frame_generator')
  const effectiveUp =
    upscaler === 'default'
      ? plan.supportsDlss
        ? 'DLSS'
        : plan.vendor === 'intel'
          ? 'XeSS'
          : 'FSR'
      : upscaler === 'off'
        ? 'TAAU'
        : upscaler === 'xess'
          ? 'XeSS'
          : upscaler.toUpperCase()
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

  const series = config.launch.console === 'series-x' ? 'Series X' : 'Series S'
  const resShort = `${dims.ow}x${dims.oh}`
  const fgShort = fgMult === 'off' || fgMult === 'default' ? 'FG Off' : `${effectiveGen} ${fgMult}`

  let chipClass = ready ? 'ok' : 'warn'
  let chipText = ready ? t('Ready') : t('Paths needed')
  if (isPlaying) {
    chipClass = 'ok'
    chipText = t('Running')
  } else if (starting) {
    chipClass = 'warn'
    chipText = t('Launching...')
  } else if (isWarming) {
    chipClass = 'warn'
    chipText = t('Warming up')
  }

  const done = process?.done ?? shaderStats.translated
  const total = process?.total ?? shaderStats.total
  const warmPct =
    isWarming && done != null && total != null && total > 0
      ? Math.round((done / total) * 100)
      : starting
        ? 45
        : 0

  const shaderSub = isWarming
    ? done != null && total != null
      ? `${done.toLocaleString()} / ${total.toLocaleString()} (${warmPct}%)`
      : t('Compiling D3D12 PSOs...')
    : cacheTelemetry && cacheTelemetry.shaderBlobsCount > 0
      ? `${cacheTelemetry.shaderBlobsCount.toLocaleString()} ${t('shaders')} / ${formatBytes(cacheTelemetry.createdPipelinesBytes ?? 0)}`
      : t('Run PSO pre-plan')

  const gameExePath = config.paths.gameDir
    ? `${config.paths.gameDir.replace(/[\\/]$/, '')}\\game_scarlett_master.exe`
    : t('Select game folder in Settings')

  return (
    <section className="hero-banner" id="heroBanner" aria-label={t('Grand Theft Auto VI')}>
      <ShaderCanvas mode={heroShader} active={busy} />
      <img className="hero-splash-img" src={heroArtworkSrc} alt="" draggable={false} />
      <div className="hero-scrim" aria-hidden="true" />

      <div className="hero-content">
        <div className="hero-title-block">
          <div className="hero-title-line">
            <h1>Grand Theft Auto VI</h1>
            <span className={`status-chip ${chipClass}`} role="status">
              <span className="dot" />
              <span>{chipText}</span>
            </span>
          </div>
          <button
            type="button"
            className="hero-path-btn"
            title={t('Copy executable path')}
            onClick={() => config.paths.gameDir && copyText(gameExePath, t('Executable path copied.'))}
          >
            {gameExePath}
          </button>
        </div>

        <div className="hero-actions">
          <div className="hero-action-group">
            {isPlaying ? (
              <button
                type="button"
                className="hero-play-btn running"
                onClick={() => void stopProcess()}
                disabled={stopping}
              >
                <StopGlyph />
                <span className="hero-play-txt">
                  <strong>{stopping ? t('STOPPING') : t('STOP SESSION')}</strong>
                  <span>
                    {formatDuration(elapsedSec * 1000)} / {resShort} / {fgShort}
                  </span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="hero-play-btn"
                onClick={() => void startProcess('play')}
                disabled={!ready || starting || isWarming}
              >
                {starting ? <span className="spin" aria-hidden="true" /> : <PlayGlyph />}
                <span className="hero-play-txt">
                  <strong>{starting ? t('LAUNCHING') : t('PLAY')}</strong>
                  <span>
                    {starting ? t('Preparing runtimes...') : `${series} / ${resShort} / ${effectiveUp} / ${fgShort}`}
                  </span>
                </span>
              </button>
            )}

            <button
              type="button"
              className="hero-bench-btn"
              disabled={!ready || starting || isPlaying}
              onClick={() => {
                if (isWarming) void stopProcess()
                else void startProcess('shaders')
              }}
            >
              <Icon name="refresh" size={15} strokeWidth={1.8} />
              <span className="hero-bench-txt">
                <strong>{isWarming ? t('Stop Warm-up') : t('Prepare Shaders')}</strong>
                <span>{shaderSub}</span>
              </span>
            </button>

            <button
              type="button"
              className="hero-sec-btn"
              onClick={() => {
                setSettingsTab('picture')
                setLibraryView('settings')
              }}
            >
              <Icon name="sliders" size={14} strokeWidth={1.8} />
              <span>{t('Configure')}</span>
            </button>
          </div>
        </div>
      </div>

      {warmPct > 0 && (
        <div className={`hero-progress ${isWarming || starting ? 'warn' : ''}`} aria-hidden="true">
          <div style={{ width: `${warmPct}%` }} />
        </div>
      )}
    </section>
  )
}
