import React, { useEffect } from 'react'
import { useLauncher } from '../store/LauncherContext'

const CHANGELOG_ITEMS: { version: string; title: string; points: string[] }[] = [
  {
    version: '1.2.0',
    title: 'Pipeline Sync Accuracy, RTX/Radeon/Arc Stability & Memory Safety',
    points: [
      'Fixed geometry skipping during shader compilation (4 ms PSO wait budget + skip-draw telemetry), bounded Present fence waits (2 ms default / 25 ms strict), RT indirect dispatch guards, and accurate Frame Generation overlay reporting.',
      'Enabled WDDM VRAM residency management and alias heap pooling on 8 to 12 GB GPUs, AMD SEH shader-compiler fault guards with 8-worker caps, and Streamline XeFG runtime fallbacks.',
      'Added DirectStorage zlib decompression cache, DualSense 0.95 trigger pull threshold, mouse click retention through frame hitches, and transactional save draining on exit.',
      'Exposed Pipeline Wait Policy, Present Fence Sync, RT Dispatch Guard, AMD SEH Compiler Guard, and WDDM Residency controls under Game settings.',
    ],
  },
  {
    version: '1.1.0',
    title: 'Lyra Architectural UI, Unified DLSS Controls & Carbon F9 Telemetry Deck',
    points: [
      'Ported full-fluid zero-radius Lyra UI with scoped Library sub-tabs and custom searchable controls.',
      'Simplified NVIDIA DLSS model selection into global preset and INT8 path dropdowns with full A-M Streamline support.',
      'Upgraded the in-game F9 telemetry HUD to a carbon two-mode deck: Simple compact strip on first press and Full 10-pool VRAM diagnostics card on second press.',
      'Reorganized keyboard and mouse bindings by gameplay context (On foot, Combat, Vehicle, Aircraft, Menus) with paired Xbox, PlayStation, and PC glyphs.',
      'Reported hardware sensors honestly: unsupported OS sensors show n/a instead of synthetic values.',
    ],
  },
  {
    version: '1.0.0',
    title: 'Nyxie Runtime Foundation',
    points: [
      'Portable data, save, and shader cache isolation keeping C:\\Games\\Grand Theft Auto VI read-only.',
      'Unified DXIL shader cache warming with live D3D12 PSO translation counters.',
      'NVIDIA Streamline DLSS, XeSS Frame Generation, FSR 3, and optional MFG-Unlocker verification.',
    ],
  },
]

export const Overlays: React.FC = () => {
  const { t, whatsNewOpen, setWhatsNewOpen } = useLauncher()

  useEffect(() => {
    if (!whatsNewOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWhatsNewOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [whatsNewOpen, setWhatsNewOpen])

  if (!whatsNewOpen) return null

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={e => {
        if (e.target === e.currentTarget) setWhatsNewOpen(false)
      }}
    >
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
        <div className="modal-head">
          <span id="whats-new-title">{t("What's new in Nyxie")}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={t('Close modal')}
            onClick={() => setWhatsNewOpen(false)}
          >
            x
          </button>
        </div>

        <div className="modal-body">
          {CHANGELOG_ITEMS.map(entry => (
            <section key={entry.version} style={{ marginBottom: 14 }}>
              <div className="mono" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--emerald-bright)', marginBottom: 6 }}>
                v{entry.version} / {t(entry.title)}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {entry.points.map((pt, i) => (
                  <li key={i}>{t(pt)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setWhatsNewOpen(false)}>
            {t('Got it')}
          </button>
        </div>
      </div>
    </div>
  )
}
