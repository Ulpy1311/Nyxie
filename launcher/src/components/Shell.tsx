import React, { useEffect, useState } from 'react'
import { useLauncher, type LibraryView, type MainTab } from '../store/LauncherContext'
import { windowClose, windowIsMaximized, windowMinimize, windowToggleMaximize } from '../lib/tauri'
import { Hero } from './Hero'
import { Icon, NyxieWordmark, type IconName } from './Icons'

const RAIL_ITEMS: { id: MainTab; label: string; icon: IconName }[] = [
  { id: 'Library', label: 'Library', icon: 'grid' },
  { id: 'Warmup', label: 'Warm-up', icon: 'layers' },
  { id: 'Mods', label: 'Mods', icon: 'wrench' },
  { id: 'Settings', label: 'Settings', icon: 'settings' },
]

const RAIL_TITLES: Record<MainTab, string> = {
  Library: 'Library',
  Warmup: 'Warm-up',
  Mods: 'Mods',
  Settings: 'Launcher Settings',
}

export const WorkspaceBar: React.FC = () => {
  const {
    t,
    tab,
    libraryView,
    setLibraryView,
    setTab,
    setupChecks,
    packages,
    logs,
    totalModifiedCount,
    search,
    setSearch,
    searchRef,
    mobileNav,
    setMobileNav,
    exportIniSnapshot,
  } = useLauncher()

  const isLib = tab === 'Library'
  const pcWarn = setupChecks.filter(c => c.status === 'bad' || c.status === 'warn').length
  const verifiedPkgs = packages.filter(p => p.status === 'Verified').length
  const totalPkgs = packages.length || 9

  const tabs: { id: LibraryView; label: string; icon: IconName; pill?: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: 'monitor' },
    {
      id: 'settings',
      label: 'Game settings',
      icon: 'sliders',
      pill: totalModifiedCount > 0 ? <span className="count-pill warn">{totalModifiedCount}</span> : null,
    },
    {
      id: 'setup',
      label: 'PC Setup',
      icon: 'shield',
      pill: pcWarn > 0 ? <span className="count-pill warn">{pcWarn}</span> : null,
    },
    {
      id: 'runtimes',
      label: 'Runtimes',
      icon: 'hexagon',
      pill: (
        <span className={`count-pill ${verifiedPkgs === totalPkgs ? 'ok' : 'warn'}`}>
          {verifiedPkgs}/{totalPkgs}
        </span>
      ),
    },
    {
      id: 'logs',
      label: 'Logs',
      icon: 'list',
      pill: <span className="count-pill">{logs.length}</span>,
    },
  ]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setTab('Library')
        setLibraryView('settings')
        window.setTimeout(() => {
          searchRef.current?.focus()
          searchRef.current?.select()
        }, 0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchRef, setLibraryView, setTab])

  return (
    <div className="subtab-bar">
      <div className="subtab-left">
        <button
          type="button"
          className="mobile-nav-btn"
          aria-label={t('Toggle menu')}
          aria-expanded={mobileNav}
          onClick={() => setMobileNav(!mobileNav)}
        >
          <Icon name="menu" size={15} strokeWidth={1.8} />
        </button>

        {isLib ? (
          <div className="subtabs" role="tablist" aria-label={t('Library sections')}>
            {tabs.map(item => {
              const active = libraryView === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`subtab ${active ? 'active' : ''}`}
                  onClick={() => setLibraryView(item.id)}
                >
                  <Icon name={item.icon} />
                  <span>{t(item.label)}</span>
                  {item.pill}
                </button>
              )
            })}
          </div>
        ) : (
          <strong className="workspace-bar-title">{t(RAIL_TITLES[tab])}</strong>
        )}
      </div>

      <div className="subtab-tools">
        <div className="search-wrap">
          <Icon name="search" strokeWidth={1.8} />
          <input
            ref={searchRef}
            type="search"
            className="search-input"
            placeholder={t('Search settings...')}
            aria-label={t('Search all game settings')}
            value={search}
            onChange={e => {
              const next = e.target.value
              setSearch(next)
              if (next.trim() && (tab !== 'Library' || libraryView !== 'settings')) {
                setTab('Library')
                setLibraryView('settings')
              }
            }}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                setSearch('')
                e.currentTarget.blur()
              }
            }}
          />
          {search ? (
            <button
              type="button"
              className="search-clear"
              aria-label={t('Clear search')}
              onClick={() => setSearch('')}
            >
              x
            </button>
          ) : (
            <span className="kbd-hint">Ctrl+K</span>
          )}
        </div>

        <button type="button" className="btn btn-sm" onClick={exportIniSnapshot}>
          {t('Export INI')}
        </button>
      </div>
    </div>
  )
}

export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    t,
    appVersion,
    tab,
    setTab,
    ready,
    process,
    starting,
    modsState,
    mobileNav,
    setMobileNav,
    updateInfo,
    updateChecking,
    updateInstalling,
    checkUpdate,
    installUpdate,
    setWhatsNewOpen,
    notice,
    clearNotice,
    savingText,
  } = useLauncher()

  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void windowIsMaximized().then(setMaximized).catch(() => undefined)
  }, [])

  const isRunning = Boolean(process?.active)
  const isWarming = isRunning && process?.kind === 'shaders'
  const engineWarn = starting || isWarming
  const engineText = isWarming
    ? t('Preload')
    : isRunning
      ? t('Running')
      : starting
        ? t('Launching')
        : ready
          ? t('Ready')
          : t('Setup')

  const modsOn = modsState?.mods.filter(m => m.enabled).length ?? 0

  return (
    <>
      <header className="titlebar">
        <div className="titlebar-drag" data-tauri-drag-region>
          <span className="titlebar-crumb">
            <strong>Nyxie</strong> / Grand Theft Auto VI
          </span>
        </div>

        <div className="titlebar-right">
          {savingText && (
            <span className="save-pill" role="status">
              <span className="dot-live" />
              <span>{savingText}</span>
            </span>
          )}
          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              aria-label={t('Minimize')}
              onClick={() => void windowMinimize()}
            >
              <Icon name="winMin" size={11} />
            </button>
            <button
              type="button"
              className="win-btn"
              aria-label={maximized ? t('Restore') : t('Maximize')}
              onClick={() => void windowToggleMaximize().then(setMaximized)}
            >
              <Icon name={maximized ? 'winRestore' : 'winMax'} size={11} />
            </button>
            <button
              type="button"
              className="win-btn win-close"
              aria-label={t('Close')}
              onClick={() => void windowClose()}
            >
              <Icon name="winClose" size={11} />
            </button>
          </div>
        </div>
      </header>

      <div className="shell">
        <div
          className={`rail-backdrop ${mobileNav ? 'open' : ''}`}
          onClick={() => setMobileNav(false)}
        />
        <aside className={`rail ${mobileNav ? 'open' : ''}`} id="railNav" aria-label={t('Primary navigation')}>
          <div className="rail-brand">
            <NyxieWordmark />
          </div>

          <nav className="rail-nav">
            <div className="rail-group-label">{t('Workspace')}</div>
            {RAIL_ITEMS.map(item => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`rail-btn ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setTab(item.id)
                    setMobileNav(false)
                  }}
                >
                  <Icon name={item.icon} />
                  <span>{t(item.label)}</span>
                  {item.id === 'Library' && <span className="count-pill ok">1</span>}
                  {item.id === 'Mods' && modsOn > 0 && <span className="count-pill">{modsOn}</span>}
                </button>
              )
            })}
          </nav>

          <div className="rail-foot">
            <div className="status-box">
              <div className="status-box-top">
                <span>{t('Status')}</span>
                <span className="channel-tag">PUBLIC</span>
              </div>
              <div className="status-kv">
                <span>
                  <span className={`dot-live ${engineWarn ? 'warn' : !ready ? 'warn' : ''}`} />
                  {t('Engine')}
                </span>
                <strong>{engineText}</strong>
              </div>
              <div className="status-kv">
                <span>{t('Launcher')}</span>
                <strong>{appVersion}</strong>
              </div>
              <button type="button" className="rail-link-btn" onClick={() => setWhatsNewOpen(true)}>
                <span>{t("What's new")}</span>
                <span>{'->'}</span>
              </button>
            </div>

            <div className="rail-ver-row">
              <span>v{appVersion}</span>
              {updateInfo?.updateAvailable ? (
                <button
                  type="button"
                  className="has-update"
                  onClick={() => void installUpdate()}
                  disabled={updateInstalling}
                >
                  {updateInstalling ? t('Updating...') : t('Update v{0}', updateInfo.latestVersion)}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void checkUpdate(true)}
                  disabled={updateChecking}
                >
                  {updateChecking ? t('Checking...') : t('Check updates')}
                </button>
              )}
            </div>
          </div>
        </aside>

        <div className="main-col">
          <main className="workspace-scroll" id="workspaceScroll">
            {tab === 'Library' && <Hero />}
            <WorkspaceBar />
            {notice && (
              <div className={`notice-strip ${notice.error ? 'err' : ''}`} role="status">
                <span>{notice.text}</span>
                <div className="notice-actions">
                  {notice.actions?.map((act, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`btn btn-sm ${act.primary ? 'btn-primary' : ''}`}
                      onClick={act.onClick}
                    >
                      {act.label}
                    </button>
                  ))}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={clearNotice}>
                    x
                  </button>
                </div>
              </div>
            )}
            <div className="workspace-body">{children}</div>
          </main>
        </div>
      </div>
    </>
  )
}
