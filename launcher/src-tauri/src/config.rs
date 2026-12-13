use std::{
    env, fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

use crate::settings::{self, DEFAULT, SETTINGS};

pub const GAME_EXE: &str = "game_scarlett_master.exe";
pub const THEME_TOKENS: &[&str] = &[
    "bg",
    "bg-elevated",
    "surface",
    "surface-hover",
    "border",
    "border-strong",
    "fg",
    "fg-muted",
    "fg-subtle",
    "accent",
    "accent-fg",
    "ok",
    "warn",
    "danger",
];

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Paths {
    pub game_dir: PathBuf,
    pub larp_exe: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub bindings: PathBuf,
    pub shader_replace: PathBuf,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LaunchOptions {
    pub console: String,
    pub resolution: String,
    pub skip_intro: bool,
    pub stream_budget: Option<u64>,
    pub card_budget: Option<u64>,
    pub kept_mips_mb: Option<u64>,
    pub ultimate_edition: bool,
    pub vice_city_pack: bool,
    pub dlss_preset: String,
    pub dlss_preset_dlaa: String,
    pub dlss_preset_ultra_quality: String,
    pub dlss_preset_quality: String,
    pub dlss_preset_balanced: String,
    pub dlss_preset_performance: String,
    pub rr_preset: String,
    pub dlss_int8: String,
    pub rt: String,
    pub mip_bias_mode: String,
    pub mip_bias: Option<f32>,
    pub anisotropy: String,
    pub image_telemetry: bool,
    pub stream_pressure_margin_pct: Option<u64>,
    pub subrender_workers: u8,
    pub lazy_pipelines: bool,
    pub gpu_crash_diagnostics: bool,
    pub parachute_guard: bool,
    pub perf_overlay: bool,
    pub perf_key: String,
    pub perf_adv_key: String,
    pub perf_position: String,
    pub perf_start_mode: String,
    pub perf_sections: String,
    pub hide_pipeline_banner: bool,
    pub auto_minimize: bool,
    pub game_language: String,
    pub ultrawide: bool,
    pub mods_enabled: bool,
    pub allow_tearing: bool,
    pub vsync: bool,
    pub async_compute: bool,
    pub f16_native: bool,
    pub weather_fix: bool,
    pub master_volume: u8,
    pub audio_muted: bool,
    pub audio_decoder: String,
    pub audio_async: bool,
    pub audio_buffer_ms: u16,
    pub audio_priority: bool,
    pub xma_hold_ms: u16,
    pub haptics_gain_db: i8,
    pub rt_fast_trace: String,
    pub rt_denoiser: String,
    pub ds_triggers: bool,
    pub ds_trigger_strength: String,
    pub ds_lightbar: String,
    pub ds_haptics: bool,
    pub dstorage_cache_gb: Option<u64>,
    pub use_mfg_unlocker: bool,
    pub mfg_unlocker: PathBuf,
    pub pipeline_wait_mode: String,
    pub present_sync_mode: String,
    pub rt_dispatch_guard: bool,
    pub compiler_guard: bool,
    pub residency_priority: bool,
}

impl Default for LaunchOptions {
    fn default() -> Self {
        Self {
            console: "series-s".into(),
            resolution: DEFAULT.into(),
            skip_intro: true,
            stream_budget: None,
            card_budget: None,
            kept_mips_mb: None,
            ultimate_edition: false,
            vice_city_pack: false,
            dlss_preset: DEFAULT.into(),
            dlss_preset_dlaa: DEFAULT.into(),
            dlss_preset_ultra_quality: DEFAULT.into(),
            dlss_preset_quality: DEFAULT.into(),
            dlss_preset_balanced: DEFAULT.into(),
            dlss_preset_performance: DEFAULT.into(),
            rr_preset: DEFAULT.into(),
            dlss_int8: "off".into(),
            rt: "hardware".into(),
            mip_bias_mode: "auto".into(),
            mip_bias: None,
            anisotropy: "16".into(),
            image_telemetry: true,
            stream_pressure_margin_pct: None,
            subrender_workers: 8,
            lazy_pipelines: false,
            gpu_crash_diagnostics: false,
            parachute_guard: false,
            perf_overlay: false,
            perf_key: "F9".into(),
            perf_adv_key: "off".into(),
            perf_position: "top-left".into(),
            perf_start_mode: "off".into(),
            perf_sections: "all".into(),
            hide_pipeline_banner: false,
            auto_minimize: true,
            game_language: "auto".into(),
            ultrawide: false,
            mods_enabled: true,
            allow_tearing: true,
            vsync: false,
            async_compute: true,
            f16_native: true,
            weather_fix: false,
            master_volume: 100,
            audio_muted: false,
            audio_decoder: "auto".into(),
            audio_async: true,
            audio_buffer_ms: 60,
            audio_priority: true,
            xma_hold_ms: 50,
            haptics_gain_db: 8,
            rt_fast_trace: "auto".into(),
            rt_denoiser: "auto".into(),
            ds_triggers: true,
            ds_trigger_strength: "strong".into(),
            ds_lightbar: "dynamic".into(),
            ds_haptics: true,
            dstorage_cache_gb: None,
            use_mfg_unlocker: true,
            mfg_unlocker: PathBuf::new(),
            pipeline_wait_mode: "budget".into(),
            present_sync_mode: "bounded".into(),
            rt_dispatch_guard: false,
            compiler_guard: true,
            residency_priority: true,
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Theme {
    pub preset: String,
    pub colors: settings::Values,
    #[serde(default)]
    pub theme_version: u8,
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            preset: "mist".into(),
            colors: Default::default(),
            theme_version: 1,
        }
    }
}

/// Use the Windows display language, which may differ from the regional format.
pub fn system_language() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};
        let mut name = [0u16; 85];
        // SAFETY: the default sort ID is zero. The binding supplies the buffer length.
        let n = unsafe { LCIDToLocaleName(u32::from(GetUserDefaultUILanguage()), Some(&mut name), 0) };
        if n > 1 {
            return String::from_utf16(&name[..n as usize - 1]).ok();
        }
    }
    None
}

fn default_language() -> String {
    "auto".into()
}

pub const SUPPORTED_LANGUAGES: &[&str] = &["auto", "en", "id"];

pub const SUPPORTED_GAME_LANGUAGES: &[&str] = &[
    "auto", "en-US", "en-GB", "en-AU", "en-CA", "en-NZ", "en-IE", "en-HK", "en-SG", "en-IN",
    "en-SA", "en-ZA", "en-AE", "en-IL", "en-CZ", "en-HU", "en-SK", "en-GR", "zh-HK", "zh-TW",
    "zh-SG", "fr-FR", "fr-CA", "fr-BE", "fr-CH", "de-DE", "de-AT", "de-CH", "it-IT", "ko-KR",
    "pl-PL", "pt-PT", "pt-BR", "ru-RU", "es-MX", "es-ES", "es-US", "es-AR", "es-CL", "es-CO",
];

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Config {
    pub paths: Paths,
    pub launch: LaunchOptions,
    pub theme: Theme,
    #[serde(default = "default_language")]
    pub language: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            paths: Paths::default(),
            launch: LaunchOptions::default(),
            theme: Theme::default(),
            language: default_language(),
        }
    }
}

impl Config {
    pub fn initial(base: &Path) -> Self {
        let from_env = |key| {
            env::var_os(key)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        };
        let cwd = env::current_dir().ok();
        let launcher = env::current_exe().ok();
        let beside = launcher.as_deref().and_then(Path::parent);
        let game_dir = from_env("LARP_GAME_DIR")
            .or_else(|| {
                [cwd.as_deref(), beside, beside.and_then(Path::parent)]
                    .into_iter()
                    .flatten()
                    .find(|dir| dir.join(GAME_EXE).is_file())
                    .map(Path::to_owned)
            })
            .unwrap_or_default();
        let larp_exe = [beside, cwd.as_deref(), Some(game_dir.as_path())]
            .into_iter()
            .flatten()
            .filter(|dir| !dir.as_os_str().is_empty())
            .flat_map(|dir| {
                [
                    dir.join("nyxie.exe"),
                    dir.join("bin").join("nyxie.exe"),
                    // Legacy names from the Vodka/larp era, kept so an older
                    // install folder still finds its core executable.
                    dir.join("vodka.exe"),
                    dir.join("bin").join("vodka.exe"),
                    dir.join("larp.exe"),
                    dir.join("bin").join("larp.exe"),
                ]
            })
            .find(|file| file.is_file())
            .unwrap_or_default();
        // Never point default bindings inside the game folder; leave empty so
        // launch/keybind storage uses `dataDir\bindings.ini` and treats any
        // pre-existing `gameDir\bindings.ini` as read-only import source.
        let bindings = from_env("LARP_MNK_BINDINGS")
            .filter(|path| !is_inside_dir(path, &game_dir))
            .unwrap_or_default();
        // Portable: saves and settings always default into the launch folder,
        // never into the (external) game folder.
        let data_dir = from_env("LARP_DATA_DIR").unwrap_or_else(|| base.join("data"));
        Self {
            paths: Paths {
                game_dir,
                larp_exe,
                data_dir,
                bindings,
                cache_dir: from_env("LARP_CACHE_DIR").unwrap_or_else(|| base.join("cache")),
                shader_replace: from_env("LARP_SHADER_REPLACE").unwrap_or_default(),
            },
            ..Self::default()
        }
    }

    pub fn load(base: &Path) -> Result<Self> {
        let path = base.join("launcher-config.json");
        match fs::read(&path) {
            Ok(bytes) => {
                let raw: Option<serde_json::Value> = serde_json::from_slice(&bytes).ok();
                let had_mip_bias_mode = raw
                    .as_ref()
                    .and_then(|v| v.get("launch"))
                    .and_then(|l| l.get("mipBiasMode"))
                    .is_some();
                let had_perf_start_mode = raw
                    .as_ref()
                    .and_then(|v| v.get("launch"))
                    .and_then(|l| l.get("perfStartMode"))
                    .is_some();
                let mut config: Self = serde_json::from_slice(&bytes)
                    .with_context(|| format!("Reading {}", path.display()))?;
                let beside = env::current_exe()
                    .ok()
                    .and_then(|exe| exe.parent().map(Path::to_owned));
                let mut dirty = migrate_core_exe(&mut config.paths, beside.as_deref());
                if !had_perf_start_mode && config.launch.perf_overlay {
                    config.launch.perf_start_mode = "full".into();
                    dirty = true;
                }
                if !had_mip_bias_mode {
                    if config.launch.mip_bias.is_some() {
                        config.launch.mip_bias_mode = "custom".into();
                    } else {
                        config.launch.mip_bias_mode = "auto".into();
                    }
                    dirty = true;
                }
                if !config.launch.perf_overlay && config.launch.perf_start_mode != "off" {
                    config.launch.perf_start_mode = "off".into();
                    dirty = true;
                } else if config.launch.perf_overlay && config.launch.perf_start_mode == "off" {
                    config.launch.perf_start_mode = "full".into();
                    dirty = true;
                }
                // Portable rebase: a config written by a non-portable run points
                // cache/data at the old per-user folders; move those defaults
                // back beside the launcher. Deliberate custom paths elsewhere
                // (any other parent) are left alone.
                if let Some(beside) = beside.as_deref() {
                    for slot in [&mut config.paths.cache_dir, &mut config.paths.data_dir] {
                        let name = slot.file_name().and_then(|n| n.to_str()).unwrap_or_default();
                        let parent =
                            slot.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()).unwrap_or_default();
                        if slot.is_absolute()
                            && !slot.starts_with(beside)
                            && (parent == "app.skuza.vodka"
                                || parent == "app.skuza.nyxie"
                                || parent == "app.nyxie.launcher"
                                || parent == "larp-launcher")
                            && (name == "cache" || name == "data")
                        {
                            *slot = beside.join(name);
                            dirty = true;
                        }
                    }
                }
                if !config.paths.game_dir.as_os_str().is_empty()
                    && !config.paths.bindings.as_os_str().is_empty()
                    && is_inside_dir(&config.paths.bindings, &config.paths.game_dir)
                {
                    if !config.paths.data_dir.as_os_str().is_empty() {
                        let local = config.paths.data_dir.join("bindings.ini");
                        if config.paths.bindings.is_file() && !local.exists() {
                            if let Some(parent) = local.parent() {
                                let _ = fs::create_dir_all(parent);
                            }
                            let _ = fs::copy(&config.paths.bindings, &local);
                        }
                    }
                    config.paths.bindings.clear();
                    dirty = true;
                }
                let clamped = config.launch.subrender_workers.clamp(5, 8);
                if clamped != config.launch.subrender_workers {
                    config.launch.subrender_workers = clamped;
                    dirty = true;
                }
                if !matches!(config.launch.rt.as_str(), "hardware" | "off") {
                    config.launch.rt = "hardware".into();
                    dirty = true;
                }
                if !SUPPORTED_LANGUAGES.contains(&config.language.as_str()) {
                    config.language = default_language();
                    dirty = true;
                }
                if !SUPPORTED_GAME_LANGUAGES.contains(&config.launch.game_language.as_str()) {
                    config.launch.game_language = "auto".into();
                    dirty = true;
                }
                if config.theme.theme_version < 1 {
                    if config.theme.preset == "ember" && config.theme.colors.is_empty() {
                        config.theme.preset = "mist".into();
                    }
                    config.theme.theme_version = 1;
                    dirty = true;
                }
                if dirty {
                    let _ = config.save(base);
                }
                Ok(config)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::initial(base)),
            Err(error) => Err(error).with_context(|| format!("Opening {}", path.display())),
        }
    }

    pub fn save(&self, base: &Path) -> Result<()> {
        self.validate()?;
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        settings::atomic_write(&base.join("launcher-config.json"), &bytes)
    }

    pub fn validate(&self) -> Result<()> {
        let options = &self.launch;
        ensure!(
            matches!(options.console.as_str(), "series-x" | "series-s"),
            "Choose a console"
        );
        ensure!(
            options.resolution == DEFAULT
                || SETTINGS.iter().any(|def| {
                    def.key == "resolution"
                        && def
                            .choices
                            .iter()
                            .any(|choice| choice.text == options.resolution)
                }),
            "Choose a supported resolution"
        );
        for (label, preset) in [
            ("DLSS preset", &options.dlss_preset),
            ("DLSS DLAA preset", &options.dlss_preset_dlaa),
            ("DLSS Ultra Quality preset", &options.dlss_preset_ultra_quality),
            ("DLSS Quality preset", &options.dlss_preset_quality),
            ("DLSS Balanced preset", &options.dlss_preset_balanced),
            ("DLSS Performance preset", &options.dlss_preset_performance),
        ] {
            ensure!(
                matches!(
                    preset.as_str(),
                    "default" | "M" | "L" | "K" | "J" | "E" | "D" | "C" | "B" | "A"
                ),
                "Choose a supported {label}"
            );
        }
        ensure!(
            matches!(
                options.rr_preset.as_str(),
                "default" | "A" | "B" | "C" | "D" | "E" | "F" | "G" | "J" | "K" | "L" | "M"
            ),
            "Choose a supported Ray Reconstruction preset"
        );
        ensure!(
            matches!(
                options.mip_bias_mode.as_str(),
                "auto-soft" | "auto" | "custom" | "off"
            ),
            "Choose a supported mip bias mode"
        );
        ensure!(
            matches!(
                options.anisotropy.as_str(),
                "off" | "2" | "4" | "8" | "16"
            ),
            "Choose a supported anisotropic filtering level"
        );
        ensure!(
            matches!(
                options.dlss_int8.as_str(),
                "off"
                    | "auto-precision"
                    | "auto-performance"
                    | "m-int8"
                    | "m-perf"
                    | "l-int8"
                    | "l-perf"
            ),
            "Choose a supported DLSS INT8 mode"
        );
        ensure!(
            matches!(options.rt.as_str(), "hardware" | "off"),
            "Choose a ray tracing mode"
        );
        ensure!(
            matches!(
                options.pipeline_wait_mode.as_str(),
                "budget" | "strict" | "async"
            ),
            "Choose a supported pipeline wait mode"
        );
        ensure!(
            matches!(options.present_sync_mode.as_str(), "bounded" | "strict"),
            "Choose a supported present sync mode"
        );
        ensure!(
            matches!(
                options.perf_position.as_str(),
                "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top-center" | "bottom-center"
            ),
            "Choose a performance panel position"
        );
        ensure!(
            matches!(options.perf_start_mode.as_str(), "off" | "simple" | "full"),
            "Choose a performance panel start mode"
        );
        ensure!(
            options.master_volume <= 100,
            "Master volume must be between 0 and 100%"
        );
        ensure!(
            matches!(options.audio_decoder.as_str(), "auto" | "pure"),
            "Choose a supported audio decoder"
        );
        ensure!(
            (20..=250).contains(&options.audio_buffer_ms),
            "Audio buffer latency must be between 20 and 250 ms"
        );
        ensure!(
            options.xma_hold_ms <= 500,
            "XMA stream hold must be between 0 and 500 ms"
        );
        ensure!(
            (-12..=20).contains(&options.haptics_gain_db),
            "Haptics gain must be between -12 and +20 dB"
        );
        ensure!(
            matches!(options.rt_fast_trace.as_str(), "auto" | "tlas" | "off"),
            "Choose a valid fast trace mode"
        );
        ensure!(
            matches!(options.rt_denoiser.as_str(), "auto" | "reflections" | "off"),
            "Choose a valid title denoiser mode"
        );
        ensure!(
            SUPPORTED_LANGUAGES.contains(&self.language.as_str()),
            "Choose a supported launcher language"
        );
        ensure!(
            SUPPORTED_GAME_LANGUAGES.contains(&options.game_language.as_str()),
            "Choose a supported game language"
        );
        ensure!(
            options.mip_bias.is_none_or(f32::is_finite),
            "Mip bias must be a finite number"
        );
        ensure!(
            (5..=8).contains(&options.subrender_workers),
            "Subrender workers must be between 5 and 8"
        );
        for (label, value) in [
            ("Stream budget", options.stream_budget),
            ("Card budget", options.card_budget),
        ] {
            ensure!(
                value.is_none_or(|amount| (1..=(u64::MAX >> 20)).contains(&amount)),
                "{label} must be a positive number of MB"
            );
        }
        ensure!(
            options.stream_pressure_margin_pct.is_none_or(|pct| pct <= 50),
            "Streaming pressure margin must be between 0 and 50%"
        );
        ensure!(
            options
                .dstorage_cache_gb
                .is_none_or(|amount| amount <= (u64::MAX >> 30)),
            "DirectStorage cache cap is too large"
        );
        ensure!(
            matches!(
                self.theme.preset.as_str(),
                "mist" | "ember" | "obsidian" | "paper" | "zinc" | "chalk"
            ),
            "Unknown theme"
        );
        for (key, value) in &self.theme.colors {
            let digits = value.strip_prefix('#').unwrap_or("");
            ensure!(
                THEME_TOKENS.contains(&key.as_str())
                    && digits.len() == 6
                    && digits.bytes().all(|digit| digit.is_ascii_hexdigit()),
                "Invalid theme color {key}"
            );
        }
        Ok(())
    }
}

pub fn absolute(path: &Path) -> Result<PathBuf> {
    ensure!(path.is_absolute(), "Choose an absolute path");
    // Keep the user-facing Windows path syntax for arguments and environment variables.
    Ok(path.to_owned())
}

fn normalize_for_compare(path: &Path) -> PathBuf {
    use std::path::Component;
    let resolved = if let Some(anchor) = path.ancestors().find(|dir| dir.exists()) {
        if let Ok(canon) = anchor.canonicalize()
            && let Ok(tail) = path.strip_prefix(anchor)
        {
            canon.join(tail)
        } else {
            path.to_path_buf()
        }
    } else {
        path.to_path_buf()
    };
    let mut out = PathBuf::new();
    for comp in resolved.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            _ => out.push(comp.as_os_str()),
        }
    }
    out
}

pub fn is_inside_dir(path: &Path, dir: &Path) -> bool {
    if path.as_os_str().is_empty() || dir.as_os_str().is_empty() {
        return false;
    }
    let path_norm = normalize_for_compare(path);
    let dir_norm = normalize_for_compare(dir);
    let mut p_iter = path_norm.components();
    for d_comp in dir_norm.components() {
        let Some(p_comp) = p_iter.next() else {
            return false;
        };
        let equal = if cfg!(windows) {
            p_comp
                .as_os_str()
                .to_string_lossy()
                .eq_ignore_ascii_case(&d_comp.as_os_str().to_string_lossy())
        } else {
            p_comp == d_comp
        };
        if !equal {
            return false;
        }
    }
    true
}

pub fn allow_game_dir_writes() -> bool {
    matches!(
        env::var("LARP_ALLOW_GAME_DIR_WRITES").ok().as_deref(),
        Some("1" | "true" | "TRUE" | "yes" | "YES")
    )
}

pub fn ensure_outside_game_dir(path: &Path, game_dir: &Path, label: &str) -> Result<()> {
    ensure!(
        allow_game_dir_writes() || !is_inside_dir(path, game_dir),
        "{label} must be outside the game folder so GTA VI files stay untouched ({})",
        path.display()
    );
    Ok(())
}

fn is_in_source_tree(path: &Path) -> bool {
    path.ancestors().any(|dir| dir.join(".larp-root").is_file())
}

pub fn writable_dir(path: &Path) -> Result<PathBuf> {
    let path = absolute(path)?;
    let parent = path
        .ancestors()
        .find(|dir| dir.exists())
        .context("This drive does not exist")?;
    let resolved = parent.canonicalize()?;
    ensure!(resolved.is_dir(), "{} is a file", parent.display());
    ensure!(
        !is_in_source_tree(&resolved),
        "Choose a folder outside the LARP source tree"
    );
    Ok(path)
}

pub fn data_dir(path: &Path) -> Result<PathBuf> {
    let dir = writable_dir(path)?;
    writable_dir(&dir.join("7952987A"))?;
    Ok(dir)
}

pub fn is_launcher_exe(path: &Path) -> bool {
    let by_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| {
            n.eq_ignore_ascii_case("nyxie-launcher.exe")
                || n.eq_ignore_ascii_case("vodka-launcher.exe")
                || n.eq_ignore_ascii_case("larp-launcher.exe")
        });
    if by_name {
        return true;
    }
    if let (Ok(given), Ok(current)) = (path.canonicalize(), std::env::current_exe().and_then(|p| p.canonicalize())) {
        return given == current;
    }
    false
}

pub fn validate_path(key: &str, path: &Path) -> Result<()> {
    match key {
        "gameDir" => {
            ensure!(
                absolute(path)?.join(GAME_EXE).is_file(),
                "Select the folder containing {GAME_EXE}"
            );
        }
        "larpExe" => {
            ensure!(
                absolute(path)?.is_file()
                    && path
                        .extension()
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe")),
                "Select the Nyxie executable (nyxie.exe)"
            );
            ensure!(
                !is_launcher_exe(path),
                "That is the launcher itself (nyxie-launcher.exe). Select nyxie.exe instead."
            );
        }
        "dataDir" => {
            data_dir(path)?;
        }
        "cacheDir" => {
            writable_dir(path)?;
        }
        "shaderReplace" => {
            ensure!(
                path.as_os_str().is_empty() || absolute(path)?.is_dir(),
                "Select a shader replacement folder"
            );
        }
        "bindings" | "mfgUnlocker" => {
            let ext = if key == "bindings" { "ini" } else { "dll" };
            ensure!(
                path.as_os_str().is_empty()
                    || (absolute(path)?.is_file()
                        && path
                            .extension()
                            .is_some_and(|given| given.eq_ignore_ascii_case(ext))),
                "Select an existing .{ext} file"
            );
        }
        _ => anyhow::bail!("Unknown path field"),
    }
    Ok(())
}

pub fn migrate_core_exe(paths: &mut Paths, beside: Option<&Path>) -> bool {
    let is_legacy_name = paths
        .larp_exe
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("larp.exe") || n.eq_ignore_ascii_case("vodka.exe"));
    if is_legacy_name
        && let Some(parent) = paths.larp_exe.parent()
    {
        let sibling = parent.join("nyxie.exe");
        if sibling.is_file() {
            paths.larp_exe = sibling;
            return true;
        }
    }
    if (paths.larp_exe.as_os_str().is_empty() || !paths.larp_exe.is_file())
        && let Some(dir) = beside
    {
        let beside_nyxie = dir.join("nyxie.exe");
        if beside_nyxie.is_file() {
            paths.larp_exe = beside_nyxie;
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dlss_int8_defaults_to_off_and_validates_modes() {
        let mut config: Config =
            serde_json::from_str(r#"{"launch": {"dlssPreset": "K"}}"#).unwrap();
        assert_eq!(config.launch.dlss_int8, "off");
        assert_eq!(config.launch.dlss_preset_ultra_quality, "default");
        assert_eq!(config.launch.stream_pressure_margin_pct, None);
        assert!(!config.launch.parachute_guard);
        for mode in [
            "off",
            "auto-precision",
            "auto-performance",
            "m-int8",
            "m-perf",
            "l-int8",
            "l-perf",
        ] {
            config.launch.dlss_int8 = mode.into();
            config.validate().unwrap();
        }
        config.launch.dlss_preset_ultra_quality = "M".into();
        config.launch.stream_pressure_margin_pct = Some(10);
        config.launch.parachute_guard = true;
        config.validate().unwrap();
        config.launch.stream_pressure_margin_pct = Some(51);
        assert_eq!(
            config.validate().unwrap_err().to_string(),
            "Streaming pressure margin must be between 0 and 50%"
        );
        config.launch.stream_pressure_margin_pct = None;
        config.launch.dlss_int8 = "unsupported".into();
        assert_eq!(
            config.validate().unwrap_err().to_string(),
            "Choose a supported DLSS INT8 mode"
        );
    }

    #[test]
    fn launcher_language_follows_windows_unless_explicitly_chosen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("launcher-config.json");
        for (json, expected) in [
            ("{}", "auto"),
            (r#"{"language":"en"}"#, "en"),
            (r#"{"language":"ar"}"#, "auto"),
            (r#"{"language":"unknown"}"#, "auto"),
        ] {
            fs::write(&path, json).unwrap();
            let config = Config::load(dir.path()).unwrap();
            assert_eq!(config.language, expected);
            assert_eq!(config.launch.game_language, "auto");
            config.validate().unwrap();
        }
    }

    #[test]
    fn preserves_rt_off_and_hardware() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch": {"rt": "off"}}"#,
        )
        .unwrap();
        let loaded = Config::load(dir.path()).unwrap();
        assert_eq!(loaded.launch.rt, "off");

        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch": {"rt": "invalid"}}"#,
        )
        .unwrap();
        let fallback = Config::load(dir.path()).unwrap();
        assert_eq!(fallback.launch.rt, "hardware");
    }

    #[test]
    fn migrates_legacy_larp_exe_to_nyxie_exe() {
        let dir = tempfile::tempdir().unwrap();
        let legacy = dir.path().join("larp.exe");
        let nyxie = dir.path().join("nyxie.exe");
        fs::write(&legacy, b"old").unwrap();
        fs::write(&nyxie, b"new").unwrap();
        let mut paths = Paths {
            larp_exe: legacy,
            ..Paths::default()
        };
        assert!(migrate_core_exe(&mut paths, None));
        assert_eq!(paths.larp_exe, nyxie);
    }

    #[test]
    fn config_round_trips_paths_launch_and_palette() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::initial(dir.path());
        config.launch.resolution = "2560x1440".into();
        config.launch.card_budget = Some(6144);
        config.launch.pipeline_wait_mode = "async".into();
        config.launch.present_sync_mode = "strict".into();
        config.launch.rt_dispatch_guard = true;
        config.launch.compiler_guard = false;
        config.launch.residency_priority = false;
        config.theme.preset = "paper".into();
        config
            .theme
            .colors
            .insert("accent".into(), "#333333".into());
        config.save(dir.path()).unwrap();
        assert_eq!(Config::load(dir.path()).unwrap(), config);
        config
            .theme
            .colors
            .insert("accent".into(), "#xyzxyz".into());
        assert!(config.save(dir.path()).is_err());
        assert_eq!(
            Config::load(dir.path()).unwrap().theme.colors["accent"],
            "#333333"
        );
    }

    #[test]
    fn migrates_bindings_out_of_game_dir_without_touching_source() {
        let dir = tempfile::tempdir().unwrap();
        let game = dir.path().join("GTA6");
        let data = dir.path().join("data");
        fs::create_dir_all(&game).unwrap();
        let game_bindings = game.join("bindings.ini");
        fs::write(&game_bindings, "Enabled = 1\nA = Shift\n").unwrap();

        let cfg = serde_json::json!({
            "paths": {
                "gameDir": game,
                "dataDir": data,
                "cacheDir": dir.path().join("cache"),
                "bindings": game_bindings
            }
        });
        fs::write(
            dir.path().join("launcher-config.json"),
            serde_json::to_vec(&cfg).unwrap(),
        )
        .unwrap();

        let loaded = Config::load(dir.path()).unwrap();
        assert!(loaded.paths.bindings.as_os_str().is_empty());
        let migrated = data.join("bindings.ini");
        assert!(migrated.is_file());
        assert_eq!(
            fs::read_to_string(&migrated).unwrap(),
            "Enabled = 1\nA = Shift\n"
        );
        assert!(game.join("bindings.ini").is_file());
        assert!(is_inside_dir(&game.join("sub").join("bindings.ini"), &game));
        assert!(!is_inside_dir(&dir.path().join("GTA6_other").join("bindings.ini"), &game));
    }

    #[test]
    fn mip_bias_mode_migrates_legacy_null_to_auto_and_preserves_custom_number() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch":{"mipBias":null}}"#,
        )
        .unwrap();
        let auto_cfg = Config::load(dir.path()).unwrap();
        assert_eq!(auto_cfg.launch.mip_bias_mode, "auto");
        assert_eq!(auto_cfg.launch.mip_bias, None);
        assert!(auto_cfg.launch.image_telemetry);

        fs::write(
            dir.path().join("launcher-config.json"),
            r#"{"launch":{"mipBias":-1.25}}"#,
        )
        .unwrap();
        let custom_cfg = Config::load(dir.path()).unwrap();
        assert_eq!(custom_cfg.launch.mip_bias_mode, "custom");
        assert_eq!(custom_cfg.launch.mip_bias, Some(-1.25));
    }
}
