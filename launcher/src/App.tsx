import React from 'react'
import { LauncherProvider, useLauncher } from './store/LauncherContext'
import { Shell } from './components/Shell'
import { Overlays } from './components/Overlays'
import { OverviewView } from './views/Overview'
import { GameSettingsView } from './views/GameSettings'
import { LogsView, ModsView, PcSetupView, RuntimesView, WarmupView } from './views/Pages'
import { SystemSettingsView } from './views/System'

const ActiveWorkspace: React.FC = () => {
  const { tab, libraryView } = useLauncher()

  if (tab === 'Warmup') return <WarmupView />
  if (tab === 'Mods') return <ModsView />
  if (tab === 'Settings') return <SystemSettingsView />

  switch (libraryView) {
    case 'settings':
      return <GameSettingsView />
    case 'setup':
      return <PcSetupView />
    case 'runtimes':
      return <RuntimesView />
    case 'logs':
      return <LogsView />
    default:
      return <OverviewView />
  }
}

export const App: React.FC = () => (
  <LauncherProvider>
    <Shell>
      <ActiveWorkspace />
    </Shell>
    <Overlays />
  </LauncherProvider>
)

export default App
