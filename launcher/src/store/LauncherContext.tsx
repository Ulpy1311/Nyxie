import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import fallbackArt from '../assets/gta6-keyart.jpg'
import { getLanguage, setLanguage as applyI18nLanguage, t as rawT } from '../i18n'
import { backendText } from '../backend-text'
import {
  ipcBootstrap,
  ipcCacheTelemetry,
  ipcCheckPath,
  ipcCheckUpdate,
  ipcFindSaves,
  ipcHardwareInfo,
  ipcImportRuntime,
  ipcImportSaves,
  ipcInstallRuntimes,
  ipcInstallUpdate,
  ipcListMods,
  ipcLoadBindings,
  ipcLoadSettings,
  ipcOpenLogs,
  ipcOpenModsFolder,
  ipcOpenUltrawideIni,
  ipcPcChecks,
  ipcPcFix,
  ipcReadGameArtwork,
  ipcResetBindings,
  ipcRuntimeStatus,
  ipcSaveBindings,
  ipcSaveConfig,
  ipcSaveSettings,
  ipcStartProcess,
  ipcStopProcess,
  ipcToggleMod,
  isTauriRuntime,
  subscribeEvents,
} from '../lib/tauri'
import { PREVIEW_CACHE, PREVIEW_CHECKS, PREVIEW_DEFINITIONS, PREVIEW_HARDWARE, PREVIEW_PACKAGES } from '../data/previewFallback'
import { IGNORED_INI_KEYS, LAUNCH_FIELDS, SETTINGS_CATEGORIES, type SettingsCategory } from '../data/settingsRegistry'
import type {
  Bindings,
  Bootstrap,
  CacheTelemetry,
  Config,
  Definition,
  Hardware,
  HeroShaderMode,
  Language,
  LaunchOptions,
  LogLine,
  ModsState,
  Package,
  Paths,
  ProcessKind,
  ProcessStatus,
  RuntimeProgress,
  SaveSource,
  SetupCheck,
  UpdateInfo,
  UpdateProgress,
  Values,
} from '../types'

export type MainTab = 'Library' | 'Warmup' | 'Mods' | 'Settings'
export type LibraryView = 'overview' | 'settings' | 'setup' | 'runtimes' | 'logs'
export type PathCheckState = { state: 'ok' | 'missing' | 'error' | 'optional'; detail: string }
export type StoredLogLine = LogLine & { timestamp: string; category: 'game' | 'shaders' | 'launcher' | 'err' }

export interface NoticeState {
  text: string
  error: boolean
  actions?: { label: string; onClick: () => void; primary?: boolean }[]
}

const DEFAULT_CONFIG: Config = {
  paths: {
    gameDir: '',
    larpExe: '',
    dataDir: '',
    bindings: '',
    cacheDir: '',
    shaderReplace: '',
  },
  launch: {
    console: 'series-s',
    resolution: 'default',
    skipIntro: true,
    streamBudget: null,
    cardBudget: null,
    keptMipsMb: null,
    ultimateEdition: false,
    viceCityPack: false,
    dlssPreset: 'default',
    dlssPresetDlaa: 'default',
    dlssPresetUltraQuality: 'default',
    dlssPresetQuality: 'default',
    dlssPresetBalanced: 'default',
    dlssPresetPerformance: 'default',
    rrPreset: 'default',
    dlssInt8: 'off',
    rt: 'hardware',
    mipBiasMode: 'auto',
    mipBias: null,
    anisotropy: '16',
    imageTelemetry: true,
    streamPressureMarginPct: null,
    subrenderWorkers: 8,
    lazyPipelines: false,
    gpuCrashDiagnostics: false,
    parachuteGuard: false,
    perfOverlay: false,
    perfKey: 'F9',
    perfAdvKey: 'off',
    perfPosition: 'top-left',
    perfStartMode: 'off',
    perfSections: 'all',
    hidePipelineBanner: false,
    autoMinimize: true,
    gameLanguage: 'auto',
    ultrawide: false,
    modsEnabled: true,
    allowTearing: true,
    vsync: false,
    asyncCompute: true,
    f16Native: true,
    weatherFix: false,
    masterVolume: 100,
    audioMuted: false,
    audioDecoder: 'auto',
    audioAsync: true,
    audioBufferMs: 60,
    audioPriority: true,
    xmaHoldMs: 50,
    hapticsGainDb: 8,
    rtFastTrace: 'auto',
    rtDenoiser: 'auto',
    dsTriggers: true,
    dsTriggerStrength: 'strong',
    dsLightbar: 'dynamic',
    dsHaptics: true,
    dstorageCacheGb: null,
    useMfgUnlocker: true,
    mfgUnlocker: '',
    pipelineWaitMode: 'budget',
    presentSyncMode: 'bounded',
    rtDispatchGuard: false,
    compilerGuard: true,
    residencyPriority: true,
  },
  theme: { preset: 'mist', colors: {} },
  language: 'en',
}

interface LauncherContextValue {
  boot?: Bootstrap
  appVersion: string
  tab: MainTab
  setTab: (next: MainTab) => void
  libraryView: LibraryView
  setLibraryView: (next: LibraryView) => void
  settingsTab: SettingsCategory
  setSettingsTab: (next: SettingsCategory) => void
  search: string
  setSearch: (q: string) => void
  searchRef: React.RefObject<HTMLInputElement | null>
  mobileNav: boolean
  setMobileNav: (open: boolean) => void

  language: string
  setLanguage: (lang: string) => void
  t: (source: string, ...args: (string | number)[]) => string

  config: Config
  defaultLaunch: LaunchOptions
  values: Values
  definitions: Map<string, Definition>
  definitionsList: Definition[]
  hardware?: Hardware
  heroArtworkSrc: string
  heroShader: HeroShaderMode
  setHeroShader: (mode: HeroShaderMode) => void

  ready: boolean
  pathStates: Record<keyof Paths, PathCheckState>
  savingText: string
  notice?: NoticeState
  clearNotice: () => void
  setNotice: (text: string, error?: boolean, actions?: NoticeState['actions']) => void

  process?: ProcessStatus
  starting: boolean
  stopping: boolean
  logs: StoredLogLine[]
  clearLogs: () => void
  lastAppliedInGame: string[]
  shaderStats: { translated: number | null; total: number | null; cached: number | null; pipelines: number | null }
  cacheTelemetry?: CacheTelemetry

  packages: Package[]
  runtimeLoading: boolean
  runtimeBusy: boolean
  runtimeProgress?: RuntimeProgress
  refreshRuntimes: () => Promise<void>
  installRuntime: (id: string | null) => Promise<void>
  importRuntime: (id: string, files: string[]) => Promise<void>

  setupChecks: SetupCheck[]
  setupLoading: boolean
  setupBusy: string | null
  setupResults: Record<string, string>
  saveSources: SaveSource[]
  refreshSetup: () => Promise<void>
  runSetupFix: (id: string) => Promise<void>
  runAllSetupFixes: () => Promise<void>
  browseExtraSaves: (folder: string) => Promise<void>
  importSaveFrom: (source: string) => Promise<void>

  modsState?: ModsState
  modsLoading: boolean
  modBusyFile: string | null
  refreshMods: () => Promise<void>
  toggleMod: (fileName: string, enable: boolean) => Promise<void>
  openModsFolder: () => Promise<void>
  openUltrawideIni: () => Promise<void>

  bindings?: Bindings
  bindingsPath: string
  bindingsExists: boolean
  bindingsLoading: boolean
  bindingsError?: string
  saveBindings: (next: Bindings) => Promise<void>
  resetBindings: () => Promise<void>
  refreshBindings: () => Promise<void>

  updateInfo?: UpdateInfo
  updateChecking: boolean
  updateInstalling: boolean
  updateProgress?: UpdateProgress
  whatsNewOpen: boolean
  setWhatsNewOpen: (open: boolean) => void
  checkUpdate: (manual?: boolean) => Promise<void>
  installUpdate: () => Promise<void>

  setSetting: (key: string, val: string) => void
  setLaunchOption: <K extends keyof LaunchOptions>(key: K, val: LaunchOptions[K]) => void
  applyRecommendedSetup: (titleWrites: Values, launchPatch: Partial<LaunchOptions>) => void
  resetCategorySettings: (cat: SettingsCategory) => Promise<void>
  resetAllSettings: () => Promise<void>
  reloadSettingsFromDisk: () => Promise<void>
  exportIniSnapshot: () => void
  importIniText: (raw: string) => void
  copyText: (text: string, label?: string) => void
  totalModifiedCount: number
  changePath: (key: keyof Paths | 'mfgUnlocker', value: string) => Promise<void>
  startProcess: (kind: ProcessKind) => Promise<void>
  stopProcess: () => Promise<void>
  refreshCacheTelemetry: () => Promise<void>
  openLogsFolder: () => Promise<void>
}

const LauncherContext = createContext<LauncherContextValue | null>(null)

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function nowTime(): string {
  const d = new Date()
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

function classifyLog(line: LogLine): StoredLogLine['category'] {
  if (line.source === 'stderr' || /error|panic|exception|failed/i.test(line.text)) return 'err'
  if (/shader|pipeline|dxil|translated|cached/i.test(line.text)) return 'shaders'
  if (/launcher/i.test(line.text)) return 'launcher'
  return 'game'
}

export const LauncherProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [boot, setBoot] = useState<Bootstrap | undefined>(undefined)
  const [tab, setTab] = useState<MainTab>('Library')
  const [libraryView, setLibraryView] = useState<LibraryView>('overview')
  const [settingsTab, setSettingsTab] = useState<SettingsCategory>('picture')
  const [search, setSearch] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [language, setLangState] = useState<string>(getLanguage())

  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG)
  const [defaultLaunch, setDefaultLaunch] = useState<LaunchOptions>(DEFAULT_CONFIG.launch)
  const [values, setValues] = useState<Values>({})
  const [definitionsList, setDefinitionsList] = useState<Definition[]>([])
  const [hardware, setHardware] = useState<Hardware | undefined>(undefined)
  const [heroArtworkSrc, setHeroArtworkSrc] = useState<string>(fallbackArt)
  const [heroShader, setHeroShaderState] = useState<HeroShaderMode>(() => {
    try {
      const saved = localStorage.getItem('nyxie.heroShader')
      return saved === 'mist' || saved === 'topo' || saved === 'grid' || saved === 'off' ? saved : 'mist'
    } catch {
      return 'mist'
    }
  })

  const [ready, setReady] = useState(false)
  const [pathStates, setPathStates] = useState<Record<keyof Paths, PathCheckState>>({
    gameDir: { state: 'missing', detail: 'Checking...' },
    larpExe: { state: 'missing', detail: 'Checking...' },
    dataDir: { state: 'missing', detail: 'Checking...' },
    cacheDir: { state: 'missing', detail: 'Checking...' },
    bindings: { state: 'optional', detail: 'Optional' },
    shaderReplace: { state: 'optional', detail: 'Auto' },
  })
  const [savingText, setSavingText] = useState('')
  const [notice, setNoticeState] = useState<NoticeState | undefined>(undefined)

  const [process, setProcess] = useState<ProcessStatus | undefined>(undefined)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [logs, setLogs] = useState<StoredLogLine[]>([])
  const [lastAppliedInGame, setLastAppliedInGame] = useState<string[]>([])
  const [shaderStats, setShaderStats] = useState<{
    translated: number | null
    total: number | null
    cached: number | null
    pipelines: number | null
  }>({ translated: null, total: null, cached: null, pipelines: null })
  const [cacheTelemetry, setCacheTelemetry] = useState<CacheTelemetry | undefined>(undefined)

  const [packages, setPackages] = useState<Package[]>([])
  const [runtimeLoading, setRuntimeLoading] = useState(false)
  const [runtimeBusy, setRuntimeBusy] = useState(false)
  const [runtimeProgress, setRuntimeProgress] = useState<RuntimeProgress | undefined>(undefined)

  const [setupChecks, setSetupChecks] = useState<SetupCheck[]>([])
  const [setupLoading, setSetupLoading] = useState(false)
  const [setupBusy, setSetupBusy] = useState<string | null>(null)
  const [setupResults, setSetupResults] = useState<Record<string, string>>({})
  const [saveSources, setSaveSources] = useState<SaveSource[]>([])

  const [modsState, setModsState] = useState<ModsState | undefined>(undefined)
  const [modsLoading, setModsLoading] = useState(false)
  const [modBusyFile, setModBusyFile] = useState<string | null>(null)

  const [bindings, setBindings] = useState<Bindings | undefined>(undefined)
  const [bindingsPath, setBindingsPath] = useState('')
  const [bindingsExists, setBindingsExists] = useState(false)
  const [bindingsLoading, setBindingsLoading] = useState(false)
  const [bindingsError, setBindingsError] = useState<string | undefined>(undefined)

  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | undefined>(undefined)
  const [updateChecking, setUpdateChecking] = useState(false)
  const [updateInstalling, setUpdateInstalling] = useState(false)
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | undefined>(undefined)
  const [whatsNewOpen, setWhatsNewOpen] = useState(false)

  const pendingWritesRef = useRef<Values>({})
  const flushTimerRef = useRef<number | undefined>(undefined)
  const configTimerRef = useRef<number | undefined>(undefined)
  const saveFlashTimerRef = useRef<number | undefined>(undefined)
  const configRef = useRef<Config>(DEFAULT_CONFIG)
  configRef.current = config
  const valuesRef = useRef<Values>(values)
  valuesRef.current = values

  const definitions = useMemo(() => {
    const map = new Map<string, Definition>()
    for (const d of definitionsList) map.set(d.key, d)
    return map
  }, [definitionsList])

  const t = useCallback(
    (source: string, ...args: (string | number)[]) => {
      void language
      return rawT(source, ...args)
    },
    [language],
  )

  const setNotice = useCallback(
    (text: string, error = false, actions?: NoticeState['actions']) => {
      setNoticeState(text ? { text: backendText(text), error, actions } : undefined)
    },
    [],
  )

  const clearNotice = useCallback(() => setNoticeState(undefined), [])

  const flashSaved = useCallback((label: string) => {
    setSavingText(label)
    window.clearTimeout(saveFlashTimerRef.current)
    saveFlashTimerRef.current = window.setTimeout(() => setSavingText(''), 2000)
  }, [])

  const setLanguage = useCallback(
    (nextLang: string) => {
      const lang = (nextLang === 'id' || nextLang === 'auto' ? nextLang : 'en') as Language
      applyI18nLanguage(lang, boot?.systemLanguage ?? null)
      setLangState(getLanguage())
      const nextCfg: Config = { ...configRef.current, language: lang }
      setConfig(nextCfg)
      if (isTauriRuntime()) {
        void ipcSaveConfig(nextCfg).catch(() => undefined)
      }
    },
    [boot?.systemLanguage],
  )

  const setHeroShader = useCallback((mode: HeroShaderMode) => {
    setHeroShaderState(mode)
    try {
      localStorage.setItem('nyxie.heroShader', mode)
    } catch {
      // ignore storage errors
    }
  }, [])

  const evaluatePaths = useCallback(async (paths: Paths) => {
    if (!isTauriRuntime()) {
      setPathStates({
        gameDir: { state: 'ok', detail: 'Preview' },
        larpExe: { state: 'ok', detail: 'Preview' },
        dataDir: { state: 'ok', detail: 'Preview' },
        cacheDir: { state: 'ok', detail: 'Preview' },
        bindings: { state: 'optional', detail: 'Optional' },
        shaderReplace: { state: 'optional', detail: 'Auto' },
      })
      setReady(true)
      return
    }
    const keys: (keyof Paths)[] = ['gameDir', 'larpExe', 'dataDir', 'cacheDir', 'bindings', 'shaderReplace']
    const required: (keyof Paths)[] = ['gameDir', 'larpExe', 'dataDir', 'cacheDir']
    const results = await Promise.allSettled(keys.map(k => ipcCheckPath(k, paths[k])))
    const nextStates: Record<keyof Paths, PathCheckState> = { ...pathStates }
    keys.forEach((key, idx) => {
      const val = paths[key]
      const res = results[idx]
      const isOptional = key === 'bindings' || key === 'shaderReplace'
      if (res.status === 'fulfilled') {
        if (isOptional && !val) {
          nextStates[key] = { state: 'optional', detail: key === 'shaderReplace' ? 'Auto' : 'Optional' }
        } else {
          nextStates[key] = { state: 'ok', detail: isOptional ? 'Active' : 'Ready' }
        }
      } else {
        nextStates[key] = {
          state: val ? 'error' : 'missing',
          detail: val ? String(res.reason) : 'Not set',
        }
      }
    })
    setPathStates(nextStates)
    setReady(required.every(k => nextStates[k].state === 'ok'))
  }, [])

  const refreshCacheTelemetry = useCallback(async () => {
    if (!isTauriRuntime()) return
    try {
      const data = await ipcCacheTelemetry(configRef.current.paths.cacheDir, configRef.current.paths.larpExe)
      setCacheTelemetry(data)
    } catch {
      // ignore background scan errors
    }
  }, [])

  const refreshRuntimes = useCallback(async () => {
    if (!isTauriRuntime() || !configRef.current.paths.larpExe) return
    setRuntimeLoading(true)
    try {
      const pkgs = await ipcRuntimeStatus(configRef.current.paths.larpExe)
      setPackages(pkgs)
    } catch (err) {
      setNotice(String(err), true)
    } finally {
      setRuntimeLoading(false)
    }
  }, [setNotice])

  const refreshSetup = useCallback(async () => {
    if (!isTauriRuntime()) return
    setSetupLoading(true)
    try {
      const tex = valuesRef.current.texture_detail ?? 'default'
      const [checks, saves] = await Promise.all([
        ipcPcChecks(configRef.current, configRef.current.launch.console, tex),
        configRef.current.paths.dataDir
          ? ipcFindSaves(configRef.current.paths.dataDir, null)
          : Promise.resolve([]),
      ])
      setSetupChecks(checks)
      setSaveSources(saves)
    } catch (err) {
      setNotice(String(err), true)
    } finally {
      setSetupLoading(false)
    }
  }, [setNotice])

  const refreshMods = useCallback(async () => {
    if (!isTauriRuntime()) return
    setModsLoading(true)
    try {
      const state = await ipcListMods(configRef.current.paths.gameDir, configRef.current.paths.larpExe)
      setModsState(state)
    } catch (err) {
      setNotice(String(err), true)
    } finally {
      setModsLoading(false)
    }
  }, [setNotice])

  const refreshBindings = useCallback(async () => {
    if (!isTauriRuntime()) return
    setBindingsLoading(true)
    setBindingsError(undefined)
    try {
      const payload = await ipcLoadBindings(
        configRef.current.paths.bindings,
        configRef.current.paths.gameDir,
        configRef.current.paths.dataDir,
      )
      setBindings(payload.bindings)
      setBindingsPath(payload.path)
      setBindingsExists(payload.exists)
    } catch (err) {
      setBindingsError(String(err))
    } finally {
      setBindingsLoading(false)
    }
  }, [])

  // Initial bootstrap + event subscriptions
  useEffect(() => {
    let active = true
    let unlisteners: (() => void)[] = []

    const init = async () => {
      if (!isTauriRuntime()) {
        const previewCfg: Config = {
          ...DEFAULT_CONFIG,
          paths: {
            gameDir: 'C:\\Games\\Grand Theft Auto VI',
            larpExe: 'C:\\Users\\Nyxie\\Documents\\GTA 6 Launching\\nyxie.exe',
            dataDir: 'C:\\Users\\Nyxie\\Documents\\GTA 6 Launching\\data',
            cacheDir: 'C:\\Users\\Nyxie\\Documents\\GTA 6 Launching\\cache',
            bindings: '',
            shaderReplace: '',
          },
          launch: { ...DEFAULT_CONFIG.launch, resolution: '2560x1440', perfOverlay: true, perfStartMode: 'full' },
        }
        setBoot({
          appVersion: '1.2.0',
          systemLanguage: null,
          config: previewCfg,
          configPath: '',
          defaultLaunch: DEFAULT_CONFIG.launch,
          definitions: PREVIEW_DEFINITIONS,
          notice: null,
        })
        setConfig(previewCfg)
        setDefaultLaunch(DEFAULT_CONFIG.launch)
        setDefinitionsList(PREVIEW_DEFINITIONS)
        setHardware(PREVIEW_HARDWARE)
        setCacheTelemetry(PREVIEW_CACHE)
        setPackages(PREVIEW_PACKAGES)
        setSetupChecks(PREVIEW_CHECKS)
        setValues({
          upscaler: 'dlss',
          upscaler_mode: 'balanced',
          frame_generation: '2x',
          frame_generator: 'dlss',
          frame_rate: '60',
        })
        setProcess({ active: false, kind: 'play', failed: false, message: '', done: null, total: null })
        setBindings({
          enabled: true,
          sensitivity: 0.135,
          nativeAim: true,
          aimSensitivity: 0.0015,
          invertY: false,
          menuMouse: true,
          prompts: 'auto',
          keyboardDriving: true,
          vehicleAutoCenter: 'auto',
          nativeActions: true,
          wheelWeaponSwitch: true,
          sprintMode: 'tap',
          keys: {
            MoveUp: ['W'],
            MoveDown: ['S'],
            MoveLeft: ['A'],
            MoveRight: ['D'],
            Sprint: [],
            RT: ['Mouse1'],
            LT: ['Mouse2'],
            A: ['Shift', 'Enter'],
            B: ['R', 'Backspace'],
            X: ['Space', 'X'],
            Y: ['F'],
            LB: ['Tab'],
            RB: ['Q', 'Mouse5'],
            LS: ['Ctrl'],
            RS: ['C', 'Mouse3'],
            Menu: ['Esc'],
            View: ['V'],
            DpadUp: ['Up'],
            DpadDown: ['Down'],
            DpadLeft: ['Left'],
            DpadRight: ['E', 'Right'],
            Headlights: ['H'],
            QuickThrow: ['G'],
            SwitchShoulder: ['X'],
            Dive: ['Ctrl'],
            VehicleAim: ['Mouse2'],
            Handbrake: ['Space'],
            AircraftYawLeft: ['Q'],
            AircraftYawRight: ['E'],
            Focus: ['CapsLock', 'Mouse4'],
            RightStickMouse: ['Alt'],
            LookUp: ['I'],
            LookDown: ['K'],
            LookLeft: ['J'],
            LookRight: ['L'],
          },
        })
        setReady(true)
        return
      }

      try {
        const b = await ipcBootstrap()
        if (!active) return
        setBoot(b)
        setConfig(b.config)
        setDefaultLaunch(b.defaultLaunch)
        setDefinitionsList(b.definitions)
        applyI18nLanguage(b.config.language, b.systemLanguage)
        setLangState(getLanguage())
        await evaluatePaths(b.config.paths)

        const [iniVals, hw, art, cache] = await Promise.all([
          b.config.paths.dataDir ? ipcLoadSettings(b.config.paths.dataDir).catch(() => ({})) : Promise.resolve({}),
          ipcHardwareInfo().catch(() => undefined),
          b.config.paths.gameDir ? ipcReadGameArtwork(b.config.paths.gameDir).catch(() => null) : Promise.resolve(null),
          ipcCacheTelemetry(b.config.paths.cacheDir, b.config.paths.larpExe).catch(() => undefined),
        ])
        if (!active) return
        setValues(iniVals)
        if (hw) setHardware(hw)
        if (art && art.startsWith('data:image/')) setHeroArtworkSrc(art)
        if (cache) setCacheTelemetry(cache)

        void refreshRuntimes()
        void refreshSetup()
        void refreshBindings()
        void refreshMods()

        unlisteners = await subscribeEvents({
          onProcessStatus: st => {
            if (!active) return
            setProcess(st)
            if (!st.active) {
              setStarting(false)
              setStopping(false)
              void refreshCacheTelemetry()
            }
            if (st.failed && st.message) {
              setNotice(st.message, true)
            }
          },
          onProcessLog: batch => {
            if (!active || !batch.length) return
            const ts = nowTime()
            const entries: StoredLogLine[] = batch.map(line => {
              const mProg = /(?:PROGRESS\s+|programs\s+)(\d+)\s*(?:\/|\s+translated\s+of\s+)(\d+)/i.exec(line.text)
              if (mProg) {
                setShaderStats(prev => ({ ...prev, translated: Number(mProg[1]), total: Number(mProg[2]) }))
              }
              const mPipe = /(\d+)\s+pipelines/i.exec(line.text)
              if (mPipe) {
                setShaderStats(prev => ({ ...prev, pipelines: Number(mPipe[1]) }))
              }
              const oursMatch = /ours put in:\s*(.+)$/i.exec(line.text)
              if (oursMatch) {
                const parts = oursMatch[1]
                  .split(',')
                  .map(s => s.trim())
                  .filter(Boolean)
                setLastAppliedInGame(parts)
              }
              return { ...line, timestamp: ts, category: classifyLog(line) }
            })
            setLogs(prev => {
              const merged = [...prev, ...entries]
              return merged.length > 2500 ? merged.slice(merged.length - 2500) : merged
            })
          },
          onRuntimeProgress: prog => {
            if (active) setRuntimeProgress(prog)
          },
          onUpdateProgress: prog => {
            if (active) setUpdateProgress(prog)
          },
        })
      } catch (err) {
        if (active) setNotice(String(err), true)
      }
    }

    void init()
    return () => {
      active = false
      unlisteners.forEach(fn => fn())
    }
  }, [evaluatePaths, refreshBindings, refreshCacheTelemetry, refreshMods, refreshRuntimes, refreshSetup, setNotice])

  const flushSettings = useCallback(async () => {
    const writes = { ...pendingWritesRef.current }
    pendingWritesRef.current = {}
    if (!Object.keys(writes).length || !isTauriRuntime() || !configRef.current.paths.dataDir) return
    try {
      const updated = await ipcSaveSettings(configRef.current.paths.dataDir, writes)
      setValues(updated)
      flashSaved(rawT('Saved to settings.ini'))
    } catch (err) {
      setNotice(String(err), true)
    }
  }, [flashSaved, setNotice])

  const setSetting = useCallback(
    (key: string, val: string) => {
      setValues(prev => {
        const next = { ...prev }
        if (val === 'default') delete next[key]
        else next[key] = val
        return next
      })
      pendingWritesRef.current[key] = val
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = window.setTimeout(() => {
        void flushSettings()
      }, 120)
    },
    [flushSettings],
  )

  const setLaunchOption = useCallback(
    <K extends keyof LaunchOptions>(key: K, val: LaunchOptions[K]) => {
      setConfig(prev => {
        const nextLaunch: LaunchOptions = { ...prev.launch, [key]: val }
        if (key === 'perfStartMode') {
          nextLaunch.perfOverlay = val !== 'off'
        } else if (key === 'perfOverlay') {
          if (!val) {
            nextLaunch.perfStartMode = 'off'
          } else if (nextLaunch.perfStartMode === 'off') {
            nextLaunch.perfStartMode = 'full'
          }
        }
        if (key === 'dlssPreset') {
          nextLaunch.dlssPresetDlaa = 'default'
          nextLaunch.dlssPresetUltraQuality = 'default'
          nextLaunch.dlssPresetQuality = 'default'
          nextLaunch.dlssPresetBalanced = 'default'
          nextLaunch.dlssPresetPerformance = 'default'
        }
        const nextCfg: Config = { ...prev, launch: nextLaunch }
        window.clearTimeout(configTimerRef.current)
        configTimerRef.current = window.setTimeout(() => {
          if (isTauriRuntime()) {
            void ipcSaveConfig(nextCfg)
              .then(() => flashSaved(rawT('Auto-saved')))
              .catch(err => setNotice(String(err), true))
          }
        }, 120)
        return nextCfg
      })
    },
    [flashSaved, setNotice],
  )

  const applyRecommendedSetup = useCallback(
    (titleWrites: Values, launchPatch: Partial<LaunchOptions>) => {
      if (Object.keys(titleWrites).length > 0) {
        setValues(prev => {
          const next = { ...prev }
          for (const [k, v] of Object.entries(titleWrites)) {
            if (v === 'default') delete next[k]
            else next[k] = v
            pendingWritesRef.current[k] = v
          }
          return next
        })
        window.clearTimeout(flushTimerRef.current)
        flushTimerRef.current = window.setTimeout(() => {
          void flushSettings()
        }, 100)
      }

      setConfig(prev => {
        const nextCfg: Config = {
          ...prev,
          launch: { ...prev.launch, ...launchPatch },
        }
        if (isTauriRuntime()) {
          void ipcSaveConfig(nextCfg)
            .then(() => flashSaved(rawT('Recommended settings applied')))
            .catch(err => setNotice(String(err), true))
        }
        return nextCfg
      })
    },
    [flashSaved, flushSettings, setNotice],
  )

  const resetCategorySettings = useCallback(
    async (cat: SettingsCategory) => {
      if (cat === 'controls') {
        if (isTauriRuntime()) {
          const payload = await ipcResetBindings(
            configRef.current.paths.bindings,
            configRef.current.paths.gameDir,
            configRef.current.paths.dataDir,
          )
          setBindings(payload.bindings)
          setBindingsPath(payload.path)
          setBindingsExists(payload.exists)
        }
        flashSaved(rawT('Controls reset'))
        return
      }
      const iniDeletes: Values = {}
      for (const def of definitionsList) {
        if (cat === 'picture' && !def.advanced) iniDeletes[def.key] = 'default'
        if (cat === 'upscaling' && def.key.startsWith('upscaler')) iniDeletes[def.key] = 'default'
        if (cat === 'quality' && def.advanced) iniDeletes[def.key] = 'default'
      }
      if (cat === 'picture') {
        for (const k of ['resolution', 'display_mode', 'hdr', 'frame_rate', 'texture_detail', 'draw_scale', 'crowd_density', 'traffic_density', 'scaling_mode', 'taa', 'motion_blur', 'motion_blur_limit', 'motion_blur_scale', 'gamma', 'sync_interval']) {
          iniDeletes[k] = 'default'
        }
      } else if (cat === 'upscaling') {
        for (const k of ['upscaler', 'upscaler_mode', 'upscaler_sharpening', 'upscaler_sharpener', 'frame_generator', 'frame_generation', 'reflex', 'anti_lag', 'intel_xell']) {
          iniDeletes[k] = 'default'
        }
      } else if (cat === 'raytracing') {
        iniDeletes.ray_reconstruction = 'default'
      } else if (cat === 'perfpanel') {
        iniDeletes.panel_scale = 'default'
      }

      setValues(prev => {
        const next = { ...prev }
        for (const k of Object.keys(iniDeletes)) delete next[k]
        return next
      })
      Object.assign(pendingWritesRef.current, iniDeletes)
      await flushSettings()

      const launchResets: Partial<LaunchOptions> = {}
      for (const field of LAUNCH_FIELDS) {
        if (field.category === cat) {
          Object.assign(launchResets, { [field.key]: defaultLaunch[field.key] })
        }
      }
      if (cat === 'picture') launchResets.resolution = defaultLaunch.resolution
      if (Object.keys(launchResets).length > 0) {
        const nextCfg: Config = {
          ...configRef.current,
          launch: { ...configRef.current.launch, ...launchResets },
        }
        setConfig(nextCfg)
        if (isTauriRuntime()) await ipcSaveConfig(nextCfg)
      }
      flashSaved(rawT('Category reset'))
    },
    [defaultLaunch, definitionsList, flashSaved, flushSettings],
  )

  const resetAllSettings = useCallback(async () => {
    const writes: Values = {}
    for (const k of Object.keys(valuesRef.current)) writes[k] = 'default'
    for (const def of definitionsList) writes[def.key] = 'default'
    setValues({})
    pendingWritesRef.current = writes
    await flushSettings()

    const nextCfg: Config = { ...configRef.current, launch: { ...defaultLaunch } }
    setConfig(nextCfg)
    if (isTauriRuntime()) await ipcSaveConfig(nextCfg)
    flashSaved(rawT('Defaults restored'))
  }, [defaultLaunch, definitionsList, flashSaved, flushSettings])

  const reloadSettingsFromDisk = useCallback(async () => {
    if (!isTauriRuntime() || !configRef.current.paths.dataDir) return
    try {
      const fresh = await ipcLoadSettings(configRef.current.paths.dataDir)
      setValues(fresh)
      flashSaved(rawT('Reloaded settings.ini'))
    } catch (err) {
      setNotice(String(err), true)
    }
  }, [flashSaved, setNotice])

  const changePath = useCallback(
    async (key: keyof Paths | 'mfgUnlocker', value: string) => {
      try {
        if (isTauriRuntime()) {
          await ipcCheckPath(key, value)
        }
        const nextCfg: Config =
          key === 'mfgUnlocker'
            ? { ...configRef.current, launch: { ...configRef.current.launch, mfgUnlocker: value } }
            : { ...configRef.current, paths: { ...configRef.current.paths, [key]: value } }
        setConfig(nextCfg)
        if (isTauriRuntime()) {
          await ipcSaveConfig(nextCfg)
          await evaluatePaths(nextCfg.paths)
          if (key === 'gameDir') {
            const art = await ipcReadGameArtwork(value).catch(() => null)
            if (art && art.startsWith('data:image/')) setHeroArtworkSrc(art)
          }
          if (key === 'dataDir') {
            const fresh = await ipcLoadSettings(value)
            setValues(fresh)
          }
          if (key === 'cacheDir' || key === 'larpExe') void refreshCacheTelemetry()
          if (key === 'larpExe') void refreshRuntimes()
          if (key === 'bindings' || key === 'gameDir' || key === 'dataDir') void refreshBindings()
        }
        flashSaved(rawT('Path updated'))
      } catch (err) {
        setNotice(String(err), true)
      }
    },
    [evaluatePaths, flashSaved, refreshBindings, refreshCacheTelemetry, refreshRuntimes, setNotice],
  )

  const startProcess = useCallback(
    async (kind: ProcessKind) => {
      if (!isTauriRuntime() || starting || process?.active) return
      setStarting(true)
      clearNotice()
      try {
        await flushSettings()
        await ipcStartProcess(configRef.current, kind, {})
      } catch (err) {
        setStarting(false)
        setNotice(String(err), true)
      }
    },
    [clearNotice, flushSettings, process?.active, setNotice, starting],
  )

  const stopProcess = useCallback(async () => {
    if (!isTauriRuntime() || stopping || !process?.active) return
    setStopping(true)
    try {
      await ipcStopProcess()
    } catch (err) {
      setStopping(false)
      setNotice(String(err), true)
    }
  }, [process?.active, setNotice, stopping])

  const installRuntime = useCallback(
    async (id: string | null) => {
      if (!isTauriRuntime() || runtimeBusy || !configRef.current.paths.larpExe) return
      setRuntimeBusy(true)
      try {
        const next = await ipcInstallRuntimes(configRef.current.paths.larpExe, id)
        setPackages(next)
        flashSaved(rawT('Runtime verified'))
      } catch (err) {
        setNotice(String(err), true)
      } finally {
        setRuntimeBusy(false)
        setRuntimeProgress(undefined)
      }
    },
    [flashSaved, runtimeBusy, setNotice],
  )

  const importRuntime = useCallback(
    async (id: string, files: string[]) => {
      if (!isTauriRuntime() || runtimeBusy || !configRef.current.paths.larpExe) return
      setRuntimeBusy(true)
      try {
        const next = await ipcImportRuntime(configRef.current.paths.larpExe, id, files)
        setPackages(next)
        flashSaved(rawT('Runtime imported'))
      } catch (err) {
        setNotice(String(err), true)
      } finally {
        setRuntimeBusy(false)
        setRuntimeProgress(undefined)
      }
    },
    [flashSaved, runtimeBusy, setNotice],
  )

  const runSetupFix = useCallback(
    async (id: string) => {
      if (!isTauriRuntime() || setupBusy) return
      setSetupBusy(id)
      try {
        const res = await ipcPcFix(configRef.current, id)
        setSetupResults(prev => ({ ...prev, [id]: res }))
        await refreshSetup()
      } catch (err) {
        setSetupResults(prev => ({ ...prev, [id]: String(err) }))
      } finally {
        setSetupBusy(null)
      }
    },
    [refreshSetup, setupBusy],
  )

  const runAllSetupFixes = useCallback(async () => {
    const fixable = setupChecks.filter(c => c.fix && !['gpu', 'driver', 'shaders'].includes(c.id))
    for (const c of fixable) {
      await runSetupFix(c.id)
    }
  }, [runSetupFix, setupChecks])

  const browseExtraSaves = useCallback(
    async (folder: string) => {
      if (!isTauriRuntime() || !configRef.current.paths.dataDir) return
      const found = await ipcFindSaves(configRef.current.paths.dataDir, folder)
      setSaveSources(found)
    },
    [],
  )

  const importSaveFrom = useCallback(
    async (source: string) => {
      if (!isTauriRuntime() || !configRef.current.paths.dataDir) return
      setSetupBusy('saves')
      try {
        const msg = await ipcImportSaves(source, configRef.current.paths.dataDir)
        setSetupResults(prev => ({ ...prev, [`saves:${source}`]: msg }))
        setNotice(msg, false)
      } catch (err) {
        setNotice(String(err), true)
      } finally {
        setSetupBusy(null)
      }
    },
    [setNotice],
  )

  const toggleMod = useCallback(
    async (fileName: string, enable: boolean) => {
      if (!isTauriRuntime()) return
      setModBusyFile(fileName)
      try {
        const state = await ipcToggleMod(
          configRef.current.paths.gameDir,
          configRef.current.paths.larpExe,
          fileName,
          enable,
        )
        setModsState(state)
      } catch (err) {
        setNotice(String(err), true)
      } finally {
        setModBusyFile(null)
      }
    },
    [setNotice],
  )

  const openModsFolder = useCallback(async () => {
    if (!isTauriRuntime()) return
    await ipcOpenModsFolder(configRef.current.paths.gameDir, configRef.current.paths.larpExe).catch(e =>
      setNotice(String(e), true),
    )
  }, [setNotice])

  const openUltrawideIni = useCallback(async () => {
    if (!isTauriRuntime()) return
    await ipcOpenUltrawideIni(configRef.current.paths.gameDir, configRef.current.paths.larpExe).catch(e =>
      setNotice(String(e), true),
    )
  }, [setNotice])

  const saveBindings = useCallback(
    async (next: Bindings) => {
      setBindings(next)
      if (!isTauriRuntime()) return
      try {
        const payload = await ipcSaveBindings(
          configRef.current.paths.bindings,
          configRef.current.paths.gameDir,
          configRef.current.paths.dataDir,
          next,
        )
        setBindings(payload.bindings)
        setBindingsPath(payload.path)
        setBindingsExists(payload.exists)
        flashSaved(rawT('Bindings saved'))
      } catch (err) {
        setNotice(String(err), true)
      }
    },
    [flashSaved, setNotice],
  )

  const resetBindings = useCallback(async () => {
    if (!isTauriRuntime()) return
    try {
      const payload = await ipcResetBindings(
        configRef.current.paths.bindings,
        configRef.current.paths.gameDir,
        configRef.current.paths.dataDir,
      )
      setBindings(payload.bindings)
      setBindingsPath(payload.path)
      setBindingsExists(payload.exists)
      flashSaved(rawT('Bindings reset to defaults'))
    } catch (err) {
      setNotice(String(err), true)
    }
  }, [flashSaved, setNotice])

  const checkUpdate = useCallback(
    async (manual = false) => {
      if (!isTauriRuntime() || updateChecking) return
      setUpdateChecking(true)
      try {
        const info = await ipcCheckUpdate()
        setUpdateInfo(info)
        if (manual && !info.updateAvailable) {
          setNotice(rawT('Nyxie v{0} is already up to date.', info.currentVersion))
        }
      } catch (err) {
        if (manual) setNotice(String(err), true)
      } finally {
        setUpdateChecking(false)
      }
    },
    [setNotice, updateChecking],
  )

  const installUpdate = useCallback(async () => {
    if (!isTauriRuntime() || updateInstalling) return
    setUpdateInstalling(true)
    try {
      const info = await ipcInstallUpdate(configRef.current.paths.larpExe)
      setUpdateInfo(info)
    } catch (err) {
      setNotice(String(err), true)
    } finally {
      setUpdateInstalling(false)
      setUpdateProgress(undefined)
    }
  }, [setNotice, updateInstalling])

  const openLogsFolder = useCallback(async () => {
    if (!isTauriRuntime()) return
    await ipcOpenLogs().catch(e => setNotice(String(e), true))
  }, [setNotice])

  const totalModifiedCount = useMemo(() => {
    let total = 0
    for (const [k, v] of Object.entries(values)) {
      if (!IGNORED_INI_KEYS.has(k) && v !== 'default') total++
    }
    for (const f of LAUNCH_FIELDS) {
      if (config.launch[f.key] !== defaultLaunch[f.key]) total++
    }
    return total
  }, [config.launch, defaultLaunch, values])

  const exportIniSnapshot = useCallback(() => {
    const lines = ['; Nyxie settings.ini snapshot']
    for (const [k, v] of Object.entries(valuesRef.current)) {
      if (!IGNORED_INI_KEYS.has(k) && v !== 'default') lines.push(`${k} = ${v}`)
    }
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'nyxie-settings-snapshot.ini'
    a.click()
    URL.revokeObjectURL(url)
    setNotice(rawT('Exported settings snapshot.'))
  }, [setNotice])

  const importIniText = useCallback(
    (raw: string) => {
      const writes: Values = {}
      let count = 0
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue
        const eq = trimmed.indexOf('=')
        if (eq <= 0) continue
        const key = trimmed.slice(0, eq).trim()
        const val = trimmed.slice(eq + 1).trim()
        if (!key || IGNORED_INI_KEYS.has(key)) continue
        if (!definitions.size || definitions.has(key)) {
          writes[key] = val
          count++
        }
      }
      if (count === 0) {
        setNotice(rawT('No valid settings keys found in INI file.'), true)
        return
      }
      setValues(prev => {
        const next = { ...prev }
        for (const [k, v] of Object.entries(writes)) {
          if (v === 'default') delete next[k]
          else next[k] = v
          pendingWritesRef.current[k] = v
        }
        return next
      })
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = window.setTimeout(() => {
        void flushSettings()
      }, 80)
      setNotice(rawT('Imported {0} settings from INI.', count))
    },
    [definitions, flushSettings, setNotice],
  )

  const copyText = useCallback(
    (text: string, label?: string) => {
      void navigator.clipboard.writeText(text).catch(() => undefined)
      if (label) setNotice(label)
    },
    [setNotice],
  )

  const value: LauncherContextValue = {
    boot,
    appVersion: boot?.appVersion || '1.2.0',
    tab,
    setTab,
    libraryView,
    setLibraryView,
    settingsTab,
    setSettingsTab,
    search,
    setSearch,
    searchRef,
    mobileNav,
    setMobileNav,
    language,
    setLanguage,
    t,
    config,
    defaultLaunch,
    values,
    definitions,
    definitionsList,
    hardware,
    heroArtworkSrc,
    heroShader,
    setHeroShader,
    ready,
    pathStates,
    savingText,
    notice,
    clearNotice,
    setNotice,
    process,
    starting,
    stopping,
    logs,
    clearLogs: () => setLogs([]),
    lastAppliedInGame,
    shaderStats,
    cacheTelemetry,
    packages,
    runtimeLoading,
    runtimeBusy,
    runtimeProgress,
    refreshRuntimes,
    installRuntime,
    importRuntime,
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
    modsState,
    modsLoading,
    modBusyFile,
    refreshMods,
    toggleMod,
    openModsFolder,
    openUltrawideIni,
    bindings,
    bindingsPath,
    bindingsExists,
    bindingsLoading,
    bindingsError,
    saveBindings,
    resetBindings,
    refreshBindings,
    updateInfo,
    updateChecking,
    updateInstalling,
    updateProgress,
    whatsNewOpen,
    setWhatsNewOpen,
    checkUpdate,
    installUpdate,
    setSetting,
    setLaunchOption,
    applyRecommendedSetup,
    resetCategorySettings,
    resetAllSettings,
    reloadSettingsFromDisk,
    exportIniSnapshot,
    importIniText,
    copyText,
    totalModifiedCount,
    changePath,
    startProcess,
    stopProcess,
    refreshCacheTelemetry,
    openLogsFolder,
  }

  return <LauncherContext.Provider value={value}>{children}</LauncherContext.Provider>
}

export function useLauncher(): LauncherContextValue {
  const ctx = useContext(LauncherContext)
  if (!ctx) throw new Error('useLauncher must be inside LauncherProvider')
  return ctx
}

export { SETTINGS_CATEGORIES }
