import React from 'react'
import { useLauncher } from '../store/LauncherContext'
import { PathSettingRow } from '../components/controls'
import { Icon } from '../components/Icons'
import type { HeroShaderMode } from '../types'

export const SystemSettingsView: React.FC = () => {
  const {
    t,
    appVersion,
    language,
    setLanguage,
    heroShader,
    setHeroShader,
    startProcess,
    checkUpdate,
    setWhatsNewOpen,
  } = useLauncher()

  return (
    <div id="panel-system" className="panel-pad">
      <div className="view-header">
        <div>
          <h2>{t('Launcher Settings')}</h2>
          <p>{t('Interface language, backdrop shader, folder paths, NVIDIA driver profile, and updates.')}</p>
        </div>
      </div>

      <div className="section-bar">
        <span className="section-overline">{t('Interface & Language')}</span>
      </div>
      <div className="rows-box" style={{ marginBottom: 18 }}>
        <div className="s-row">
          <div className="s-info">
            <div className="s-label"><span>{t('Launcher language')}</span></div>
            <div className="s-desc">{t('Switches UI labels and notices between English and Indonesian.')}</div>
          </div>
          <div className="s-ctrl">
            <div className="seg">
              <button
                type="button"
                className={`seg-opt ${language === 'en' ? 'active' : ''}`}
                onClick={() => setLanguage('en')}
              >
                English
              </button>
              <button
                type="button"
                className={`seg-opt ${language === 'id' ? 'active' : ''}`}
                onClick={() => setLanguage('id')}
              >
                Bahasa Indonesia
              </button>
            </div>
          </div>
        </div>

        <div className="s-row">
          <div className="s-info">
            <div className="s-label"><span>{t('Hero background shader')}</span></div>
            <div className="s-desc">{t('Real-time WebGL atmospheric layer rendered behind Overview art.')}</div>
          </div>
          <div className="s-ctrl">
            <div className="seg">
              {[
                { id: 'mist', l: 'Mist Flow' },
                { id: 'topo', l: 'Optic Topo' },
                { id: 'grid', l: 'Compute Grid' },
                { id: 'off', l: 'Off' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className={`seg-opt ${heroShader === opt.id ? 'active' : ''}`}
                  onClick={() => setHeroShader(opt.id as HeroShaderMode)}
                >
                  {t(opt.l)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="section-bar">
        <span className="section-overline">{t('Paths & Portable Storage')}</span>
      </div>
      <div className="rows-box" style={{ marginBottom: 18 }}>
        <PathSettingRow
          pathKey="gameDir"
          label="Game folder (Read-Only)"
          desc="Folder containing Grand Theft Auto VI assets. Nyxie never writes or modifies files here."
        />
        <PathSettingRow
          pathKey="larpExe"
          label="Runtime executable (nyxie.exe)"
          desc="Core Nyxie runtime binary beside bundled D3D12, Streamline, and XeSS libraries."
          ext="exe"
        />
        <PathSettingRow
          pathKey="dataDir"
          label="Portable data & saves folder"
          desc="Stores isolated saves, settings.ini, and key bindings outside the game folder."
        />
        <PathSettingRow
          pathKey="cacheDir"
          label="Shader pipeline cache folder"
          desc="Stores translated DXIL shaders and compiled D3D12 PSO archives."
        />
        <PathSettingRow
          pathKey="bindings"
          label="Custom keybind override (optional)"
          desc="Optional explicit bindings.ini override; blank uses your data folder."
          ext="ini"
        />
        <PathSettingRow
          pathKey="shaderReplace"
          label="Shader replacement folder (optional)"
          desc="Leave Auto unless testing custom DXIL shader replacements."
        />
      </div>

      <div className="section-bar">
        <span className="section-overline">{t('Driver Profile & Application Updates')}</span>
      </div>
      <div className="rows-box">
        <div className="s-row">
          <div className="s-info">
            <div className="s-label"><span>{t('NVIDIA driver shader profile')}</span></div>
            <div className="s-desc">
              {t('Raises NVIDIA shader cache heap limit for nyxie.exe to reduce 0x887A0005 resets. May request admin.')}
            </div>
          </div>
          <div className="s-ctrl">
            <button type="button" className="btn btn-sm" onClick={() => void startProcess('profile')}>
              <Icon name="spark" size={13} />
              <span>{t('Apply NV Profile')}</span>
            </button>
          </div>
        </div>

        <div className="s-row">
          <div className="s-info">
            <div className="s-label"><span>{t('Version & Release Notes')}</span></div>
            <div className="s-desc mono">Nyxie v{appVersion}</div>
          </div>
          <div className="s-ctrl">
            <button type="button" className="btn btn-sm" onClick={() => setWhatsNewOpen(true)}>
              {t("What's new")}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void checkUpdate(true)}>
              <Icon name="refresh" size={13} />
              <span>{t('Check updates')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
