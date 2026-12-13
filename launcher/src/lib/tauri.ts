import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open as dialogOpen } from '@tauri-apps/plugin-dialog'
import type {
  Bindings,
  Bootstrap,
  CacheTelemetry,
  Config,
  Hardware,
  LogLine,
  ModsState,
  Package,
  Paths,
  ProcessStatus,
  RuntimeProgress,
  SaveSource,
  SetupCheck,
  UpdateInfo,
  UpdateProgress,
  Values,
} from '../types'

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function ipcBootstrap(): Promise<Bootstrap> {
  return invoke<Bootstrap>('bootstrap')
}

export async function ipcHardwareInfo(): Promise<Hardware> {
  return invoke<Hardware>('hardware_info')
}

export async function ipcReadGameArtwork(gameDir: string): Promise<string | null> {
  return invoke<string | null>('read_game_artwork', { gameDir })
}

export async function ipcCacheTelemetry(cacheDir: string, larpExe: string): Promise<CacheTelemetry> {
  return invoke<CacheTelemetry>('cache_telemetry', { cacheDir, larpExe })
}

export async function ipcCheckPath(key: keyof Paths | 'mfgUnlocker', path: string): Promise<void> {
  return invoke<void>('check_path', { key, path })
}

export async function ipcSaveConfig(config: Config): Promise<void> {
  return invoke<void>('save_config', { config })
}

export async function ipcLoadSettings(dataDir: string): Promise<Values> {
  return invoke<Values>('load_settings', { dataDir })
}

export async function ipcSaveSettings(dataDir: string, changes: Values): Promise<Values> {
  return invoke<Values>('save_settings', { dataDir, changes })
}

export async function ipcLoadBindings(
  bindingsPath: string,
  gameDir: string,
  dataDir: string,
): Promise<{ path: string; exists: boolean; bindings: Bindings }> {
  return invoke<{ path: string; exists: boolean; bindings: Bindings }>('load_bindings', {
    bindingsPath,
    gameDir,
    dataDir,
  })
}

export async function ipcSaveBindings(
  bindingsPath: string,
  gameDir: string,
  dataDir: string,
  bindings: Bindings,
): Promise<{ path: string; exists: boolean; bindings: Bindings }> {
  return invoke<{ path: string; exists: boolean; bindings: Bindings }>('save_bindings', {
    bindingsPath,
    gameDir,
    dataDir,
    bindings,
  })
}

export async function ipcResetBindings(
  bindingsPath: string,
  gameDir: string,
  dataDir: string,
): Promise<{ path: string; exists: boolean; bindings: Bindings }> {
  return invoke<{ path: string; exists: boolean; bindings: Bindings }>('reset_bindings', {
    bindingsPath,
    gameDir,
    dataDir,
  })
}

export async function ipcStartProcess(
  config: Config,
  kind: 'play' | 'shaders' | 'profile',
  changes: Values,
): Promise<void> {
  return invoke<void>('start_process', { config, kind, changes })
}

export async function ipcStopProcess(): Promise<void> {
  return invoke<void>('stop_process')
}

export async function ipcRuntimeStatus(larpExe: string): Promise<Package[]> {
  return invoke<Package[]>('runtime_status', { larpExe })
}

export async function ipcInstallRuntimes(larpExe: string, id: string | null): Promise<Package[]> {
  return invoke<Package[]>('install_runtimes', { larpExe, id })
}

export async function ipcImportRuntime(larpExe: string, id: string, files: string[]): Promise<Package[]> {
  return invoke<Package[]>('import_runtime', { larpExe, id, files })
}

export async function ipcCheckUpdate(): Promise<UpdateInfo> {
  return invoke<UpdateInfo>('check_update')
}

export async function ipcInstallUpdate(larpExe: string): Promise<UpdateInfo> {
  return invoke<UpdateInfo>('install_update', { larpExe })
}

export async function ipcPcChecks(config: Config, consoleProfile: string, textureDetail: string): Promise<SetupCheck[]> {
  return invoke<SetupCheck[]>('pc_checks', { config, console: consoleProfile, texture: textureDetail })
}

export async function ipcPcFix(config: Config, id: string): Promise<string> {
  return invoke<string>('pc_fix', { config, id })
}

export async function ipcFindSaves(dataDir: string, extra: string | null = null): Promise<SaveSource[]> {
  return invoke<SaveSource[]>('find_saves', { dataDir, extra })
}

export async function ipcImportSaves(source: string, dataDir: string): Promise<string> {
  return invoke<string>('import_saves', { source, dataDir })
}

export async function ipcListMods(gameDir: string, larpExe: string): Promise<ModsState> {
  return invoke<ModsState>('list_mods', { gameDir, larpExe })
}

export async function ipcToggleMod(
  gameDir: string,
  larpExe: string,
  fileName: string,
  enable: boolean,
): Promise<ModsState> {
  return invoke<ModsState>('toggle_mod', { gameDir, larpExe, fileName, enable })
}

export async function ipcOpenModsFolder(gameDir: string, larpExe: string): Promise<void> {
  return invoke<void>('open_mods_folder', { gameDir, larpExe })
}

export async function ipcOpenUltrawideIni(gameDir: string, larpExe: string): Promise<void> {
  return invoke<void>('open_ultrawide_ini', { gameDir, larpExe })
}

export async function ipcOpenLogs(): Promise<void> {
  return invoke<void>('open_logs')
}

export async function ipcOpenLink(name: string): Promise<void> {
  return invoke<void>('open_link', { name })
}

export async function pickDirectory(title: string, defaultPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) return null
  const res = await dialogOpen({
    directory: true,
    multiple: false,
    title,
    defaultPath: defaultPath || undefined,
  })
  return typeof res === 'string' ? res : null
}

export async function pickSingleFile(
  title: string,
  extensions: string[],
  defaultPath?: string,
): Promise<string | null> {
  if (!isTauriRuntime()) return null
  const res = await dialogOpen({
    directory: false,
    multiple: false,
    title,
    defaultPath: defaultPath || undefined,
    filters: [{ name: title, extensions }],
  })
  return typeof res === 'string' ? res : null
}

export async function pickMultipleFiles(
  title: string,
  extensions: string[],
  defaultPath?: string,
): Promise<string[]> {
  if (!isTauriRuntime()) return []
  const res = await dialogOpen({
    directory: false,
    multiple: true,
    title,
    defaultPath: defaultPath || undefined,
    filters: [{ name: title, extensions }],
  })
  return Array.isArray(res) ? res : res ? [res] : []
}

export async function subscribeEvents(handlers: {
  onProcessStatus: (status: ProcessStatus) => void
  onProcessLog: (lines: LogLine[]) => void
  onRuntimeProgress: (progress: RuntimeProgress) => void
  onUpdateProgress: (progress: UpdateProgress) => void
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) return []
  return Promise.all([
    listen<ProcessStatus>('process-status', e => handlers.onProcessStatus(e.payload)),
    listen<LogLine[]>('process-log', e => handlers.onProcessLog(e.payload)),
    listen<RuntimeProgress>('runtime-progress', e => handlers.onRuntimeProgress(e.payload)),
    listen<UpdateProgress>('update-progress', e => handlers.onUpdateProgress(e.payload)),
  ])
}

export async function windowMinimize(): Promise<void> {
  if (!isTauriRuntime()) return
  await getCurrentWindow().minimize()
}

export async function windowToggleMaximize(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  const win = getCurrentWindow()
  await win.toggleMaximize()
  return win.isMaximized()
}

export async function windowClose(): Promise<void> {
  if (!isTauriRuntime()) return
  await getCurrentWindow().close()
}

export async function windowIsMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  return getCurrentWindow().isMaximized()
}
