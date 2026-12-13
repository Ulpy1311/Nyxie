export type Values = Record<string, string>
export type Language = 'auto' | 'en' | 'id'
export type Tab = 'Library' | 'Warmup' | 'Mods' | 'Settings'
export type LibraryView = 'overview' | 'settings' | 'setup' | 'runtimes' | 'logs'
export type ProcessKind = 'play' | 'shaders' | 'profile'
export type SettingsTab =
  | 'picture'
  | 'upscaling'
  | 'raytracing'
  | 'quality'
  | 'perfpanel'
  | 'controls'
  | 'language'
  | 'sound'
  | 'about'
export type SprintMode = 'click' | 'hold' | 'tap' | 'holda'
export type PromptStyle = 'auto' | 'keys' | 'xbox' | 'playstation'
export type AutoCenterMode = 'auto' | 'off' | 'on'
export type LogFilter = 'all' | 'game' | 'shaders'
export type PresetId = 'mist' | 'ember' | 'obsidian' | 'paper' | 'zinc' | 'chalk' | 'ink'
export type BackendPresetId = 'mist' | 'ember' | 'obsidian' | 'paper' | 'zinc' | 'chalk'
export type HeroShaderMode = 'mist' | 'topo' | 'grid' | 'off'

export interface Paths {
  gameDir: string
  larpExe: string
  dataDir: string
  cacheDir: string
  bindings: string
  shaderReplace: string
}

export interface LaunchOptions {
  console: string
  resolution: string
  skipIntro: boolean
  streamBudget: number | null
  cardBudget: number | null
  keptMipsMb: number | null
  ultimateEdition: boolean
  viceCityPack: boolean
  dlssPreset: string
  dlssPresetDlaa: string
  dlssPresetUltraQuality: string
  dlssPresetQuality: string
  dlssPresetBalanced: string
  dlssPresetPerformance: string
  rrPreset: string
  dlssInt8: string
  rt: string
  mipBiasMode: string
  mipBias: number | null
  anisotropy: string
  imageTelemetry: boolean
  streamPressureMarginPct: number | null
  subrenderWorkers: number
  lazyPipelines: boolean
  gpuCrashDiagnostics: boolean
  parachuteGuard: boolean
  perfOverlay: boolean
  perfKey: string
  perfAdvKey: string
  perfPosition: string
  perfStartMode: string
  perfSections: string
  hidePipelineBanner: boolean
  autoMinimize: boolean
  gameLanguage: string
  ultrawide: boolean
  modsEnabled: boolean
  allowTearing: boolean
  vsync: boolean
  asyncCompute: boolean
  f16Native: boolean
  weatherFix: boolean
  masterVolume: number
  audioMuted: boolean
  audioDecoder: string
  audioAsync: boolean
  audioBufferMs: number
  audioPriority: boolean
  xmaHoldMs: number
  hapticsGainDb: number
  rtFastTrace: string
  rtDenoiser: string
  dsTriggers: boolean
  dsTriggerStrength: string
  dsLightbar: string
  dsHaptics: boolean
  dstorageCacheGb: number | null
  useMfgUnlocker: boolean
  mfgUnlocker: string
  pipelineWaitMode: string
  presentSyncMode: string
  rtDispatchGuard: boolean
  compilerGuard: boolean
  residencyPriority: boolean
}

export interface Theme {
  preset: string
  colors: Values
}

export interface Config {
  paths: Paths
  launch: LaunchOptions
  theme: Theme
  language: Language
}

export interface Definition {
  key: string
  label: string
  description: string
  choices: string[]
  defaultDetail: string | null
  advanced: boolean
  launchOnly: boolean
}

export interface Bootstrap {
  appVersion: string
  systemLanguage: string | null
  config: Config
  configPath: string
  defaultLaunch: LaunchOptions
  definitions: Definition[]
  notice: string | null
}

export interface UpdateInfo {
  currentVersion: string
  latestVersion: string
  updateAvailable: boolean
  releaseName: string
  releaseUrl: string
  notes: string
  assetUrl: string | null
  assetSize: number | null
  checksumsUrl: string | null
  source?: string
}

export interface UpdateProgress {
  stage: string
  message: string
  bytes: number
  total: number | null
}

export interface Hardware {
  gpu: string | null
  vramBytes: number | null
  vendorId: number
  deviceId: number
  rtxGen: number | null
  nvidiaDriver: string | null
  cpuName: string | null
  logicalCores: number
  physicalCores: number
  pCores: number
  eCores: number
  l1CacheKb: number
  l2CacheKb: number
  l3CacheKb: number
  gpuVendor: string
  gpuArch: string
  gpuTier: number
  amdRdnaGen: number | null
  intelArcGen: number | null
  supportsDxr: boolean
  supportsDlss: boolean
  supportsNativeDlssFg: boolean
  supportsAntilag2: boolean
  supportsXell: boolean
  totalRamBytes: number | null
  monitorWidth: number | null
  monitorHeight: number | null
  monitorHz: number | null
  os: string
}

export interface CacheTelemetry {
  shaderBlobsCount: number
  createdShadersBytes: number | null
  createdPipelinesBytes: number | null
  drawnPipelinesCount: number | null
  dstorageBytes: number | null
  shaderReplacePacks: number
}

export interface ModEntry {
  fileName: string
  displayName: string
  kind: string
  enabled: boolean
  sizeBytes: number
}

export interface ModsState {
  folder: string
  folderExists: boolean
  ultrawideIni: string
  ultrawideIniExists: boolean
  mods: ModEntry[]
}

export interface ProcessStatus {
  kind: ProcessKind
  active: boolean
  message: string
  done: number | null
  total: number | null
  failed: boolean
}

export interface LogLine {
  source: string
  text: string
}

export interface StoredLogLine extends LogLine {
  category: 'game' | 'shaders'
  timestamp: string
}

export interface Package {
  id: string
  title: string
  detail: string
  folder: string
  status: 'Verified' | 'Installed' | 'Missing'
  missing: string[]
  mismatched: string[]
}

export interface RuntimeProgress {
  id: string
  message: string
  bytes: number
  total: number | null
}

export interface PathCheckState {
  state: 'ok' | 'missing' | 'optional' | 'error'
  detail: string
}

export interface ShaderStats {
  translated: number | null
  total: number | null
  cached: number | null
  pipelines: number | null
}

export interface LiveTelemetry {
  startedAt: number | null
  fps: number | null
  frameMs: number | null
}

export interface Bindings {
  /** bindings.ini `Enabled`; false when the user turned Nyxie's mouse & keyboard off (e.g. for TrueKeys). Not editable in the UI, only round-tripped. */
  enabled: boolean
  sensitivity: number
  nativeAim: boolean
  aimSensitivity: number
  invertY: boolean
  menuMouse: boolean
  prompts: PromptStyle
  keyboardDriving: boolean
  vehicleAutoCenter: AutoCenterMode
  nativeActions: boolean
  wheelWeaponSwitch: boolean
  sprintMode: SprintMode
  keys: Record<string, string[]>
}

export interface BindingsPayload {
  path: string
  exists: boolean
  bindings: Bindings
}

export interface SetupCheck {
  id: string
  title: string
  status: 'ok' | 'warn' | 'bad' | 'info'
  detail: string
  fix?: string | null
  admin: boolean
  reboot: boolean
}

export interface SaveSource {
  dataDir: string
  label: string
  slots: number
  newest: number
}
