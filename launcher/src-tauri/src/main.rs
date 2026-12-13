#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bindings;
mod config;
mod hardware;
mod mods;
mod pcsetup;
mod process;
mod runtimes;
mod save_import;
mod settings;
mod updater;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use anyhow::{Context, Result, ensure};
use config::{Config, LaunchOptions, validate_path};
use serde::Serialize;
use settings::Values;
use tauri::{AppHandle, Manager, State, WindowEvent, async_runtime};

#[derive(Clone)]
struct Launcher {
    base: PathBuf,
    operations: Arc<Mutex<()>>,
    settings_io: Arc<Mutex<()>>,
    runner: process::Runner,
}

type Reply<T> = std::result::Result<T, String>;

fn reply<T>(result: Result<T>) -> Reply<T> {
    result.map_err(|error| format!("{error:#}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    app_version: String,
    system_language: Option<String>,
    config: Config,
    config_path: PathBuf,
    default_launch: LaunchOptions,
    definitions: Vec<settings::Definition>,
    notice: Option<String>,
}

#[tauri::command]
fn bootstrap(state: State<'_, Launcher>) -> Bootstrap {
    let (config, notice) = match Config::load(&state.base) {
        Ok(config) => (config, None),
        Err(error) => (Config::initial(&state.base), Some(format!("{error:#}"))),
    };
    Bootstrap {
        app_version: updater::CURRENT_VERSION.to_owned(),
        system_language: config::system_language(),
        config,
        config_path: state.base.join("launcher-config.json"),
        default_launch: LaunchOptions::default(),
        definitions: settings::definitions(),
        notice,
    }
}

#[tauri::command]
fn hardware_info() -> hardware::Hardware {
    hardware::detect()
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = chunk.get(1).copied().map(u32::from).unwrap_or(0);
        let b2 = chunk.get(2).copied().map(u32::from).unwrap_or(0);
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 0x3F) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 0x3F) as usize] as char } else { '=' });
    }
    out
}

#[tauri::command]
async fn read_game_artwork(game_dir: PathBuf) -> Option<String> {
    async_runtime::spawn_blocking(move || {
        let splash = game_dir.join("xbs_splash.png");
        let meta = fs::metadata(&splash).ok()?;
        if !meta.is_file() || meta.len() < 1024 || meta.len() > 8 * 1024 * 1024 {
            return None;
        }
        let bytes = fs::read(&splash).ok()?;
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return None;
        }
        Some(format!("data:image/png;base64,{}", base64_encode(&bytes)))
    })
    .await
    .ok()
    .flatten()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheTelemetry {
    shader_blobs_count: u64,
    created_shaders_bytes: Option<u64>,
    created_pipelines_bytes: Option<u64>,
    drawn_pipelines_count: Option<u64>,
    dstorage_bytes: Option<u64>,
    shader_replace_packs: usize,
}

fn count_files_bounded(root: &Path, depth: u8) -> u64 {
    let Ok(entries) = fs::read_dir(root) else {
        return 0;
    };
    let mut count = 0u64;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_file() {
            count += 1;
        } else if ft.is_dir() && depth > 0 {
            count += count_files_bounded(&entry.path(), depth - 1);
        }
    }
    count
}

#[tauri::command]
async fn cache_telemetry(cache_dir: PathBuf, larp_exe: PathBuf) -> CacheTelemetry {
    async_runtime::spawn_blocking(move || {
        let shaders_dir = cache_dir.join("shaders");
        let pipelines_dir = cache_dir.join("pipelines");
        let dstorage_dir = cache_dir.join("dstorage");

        let shader_blobs_count = count_files_bounded(&shaders_dir, 2);
        let created_shaders_bytes = fs::metadata(pipelines_dir.join("created-shaders.bin"))
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len());
        let created_pipelines_bytes = fs::metadata(pipelines_dir.join("created-pipelines.bin"))
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len());
        let drawn_path = pipelines_dir.join("drawn-pipelines.txt");
        let drawn_pipelines_count = fs::metadata(&drawn_path)
            .ok()
            .filter(|m| m.is_file() && m.len() <= 8 * 1024 * 1024)
            .and_then(|_| fs::read(&drawn_path).ok())
            .map(|bytes| bytes.split(|&b| b == b'\n').filter(|line| !line.is_empty()).count() as u64);
        let dstorage_bytes = fs::metadata(dstorage_dir.join("data.bin"))
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len());

        let disk_packs = process::runtime_dir(&larp_exe)
            .ok()
            .map(|root| root.join("shader-replace"))
            .and_then(|dir| fs::read_dir(dir).ok())
            .map(|entries| {
                entries
                    .flatten()
                    .filter(|entry| {
                        entry
                            .path()
                            .extension()
                            .and_then(|ext| ext.to_str())
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("dxil"))
                    })
                    .count()
            })
            .filter(|&n| n > 0);
        let shader_replace_packs = disk_packs.unwrap_or_else(|| {
            pcsetup::SHIPPED_SHADERS
                .iter()
                .filter(|name| name.ends_with(".dxil"))
                .count()
        });

        CacheTelemetry {
            shader_blobs_count,
            created_shaders_bytes,
            created_pipelines_bytes,
            drawn_pipelines_count,
            dstorage_bytes,
            shader_replace_packs,
        }
    })
    .await
    .unwrap_or(CacheTelemetry {
        shader_blobs_count: 0,
        created_shaders_bytes: None,
        created_pipelines_bytes: None,
        drawn_pipelines_count: None,
        dstorage_bytes: None,
        shader_replace_packs: 0,
    })
}

#[tauri::command]
fn check_path(key: String, path: PathBuf) -> Reply<()> {
    reply(validate_path(&key, &path))
}

#[tauri::command]
fn save_config(state: State<'_, Launcher>, config: Config) -> Reply<()> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config.save(&state.base))
}

#[tauri::command]
fn load_settings(state: State<'_, Launcher>, data_dir: PathBuf) -> Reply<Values> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::load(&dir)))
}

#[tauri::command]
fn save_settings(state: State<'_, Launcher>, data_dir: PathBuf, changes: Values) -> Reply<Values> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::save(&dir, &changes)))
}

#[tauri::command]
fn load_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
    data_dir: PathBuf,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    let target = bindings::resolve_path(&bindings_path, &game_dir, &state.base, &data_dir);
    reply(bindings::load(&target))
}

#[tauri::command]
fn save_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
    data_dir: PathBuf,
    bindings: bindings::Bindings,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    reply(
        bindings::resolve_write_path(&bindings_path, &game_dir, &state.base, &data_dir)
            .and_then(|target| bindings::save(&target, bindings)),
    )
}

#[tauri::command]
fn reset_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
    data_dir: PathBuf,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    reply(
        bindings::resolve_write_path(&bindings_path, &game_dir, &state.base, &data_dir)
            .and_then(|target| bindings::reset(&target)),
    )
}

#[tauri::command]
fn start_process(
    app: AppHandle,
    state: State<'_, Launcher>,
    config: Config,
    kind: process::Kind,
    changes: Values,
) -> Reply<()> {
    let _operation = state
        .operations
        .try_lock()
        .map_err(|_| "Runtime installation is in progress".to_owned())?;
    let _settings = state.settings_io.lock().unwrap();
    reply(state.runner.start(app, &state.base, config, kind, changes))
}

#[tauri::command]
fn stop_process(state: State<'_, Launcher>) -> Reply<()> {
    reply(state.runner.stop())
}

#[tauri::command]
async fn runtime_status(larp_exe: PathBuf) -> Reply<Vec<runtimes::Status>> {
    async_runtime::spawn_blocking(move || {
        let root = process::runtime_dir(&larp_exe).ok();
        runtimes::list(root.as_deref())
    })
    .await
    .map_err(|error| error.to_string())
}

fn runtime_operation(
    state: &Launcher,
    exe: &Path,
    action: impl FnOnce(&Path) -> Result<()>,
) -> Result<Vec<runtimes::Status>> {
    let _operation = state
        .operations
        .try_lock()
        .map_err(|_| anyhow::anyhow!("An installation is already in progress"))?;
    ensure!(
        !state.runner.busy(),
        "Stop the current LARP operation before installing runtimes"
    );
    let root = process::runtime_dir(exe)?;
    action(&root)?;
    Ok(runtimes::list(Some(&root)))
}

#[tauri::command]
async fn install_runtimes(
    app: AppHandle,
    state: State<'_, Launcher>,
    larp_exe: PathBuf,
    id: Option<String>,
) -> Reply<Vec<runtimes::Status>> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply(runtime_operation(&state, &larp_exe, |root| {
            runtimes::install(&app, root, id.as_deref())
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn import_runtime(
    app: AppHandle,
    state: State<'_, Launcher>,
    larp_exe: PathBuf,
    id: String,
    files: Vec<PathBuf>,
) -> Reply<Vec<runtimes::Status>> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply(runtime_operation(&state, &larp_exe, |root| {
            runtimes::import(&app, root, &id, &files)
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn check_update() -> Reply<updater::UpdateInfo> {
    async_runtime::spawn_blocking(|| reply(updater::check()))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    state: State<'_, Launcher>,
    larp_exe: PathBuf,
) -> Reply<updater::UpdateInfo> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply((|| {
            let _operation = state
                .operations
                .try_lock()
                .map_err(|_| anyhow::anyhow!("Another installation or update is already in progress"))?;
            ensure!(
                !state.runner.busy(),
                "Stop Nyxie before installing an update"
            );
            updater::install_and_restart(&app, &state.base, &larp_exe)
        })())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Community links the launcher may open. Only these fixed URLs are accepted.
const COMMUNITY_LINKS: &[(&str, &str)] = &[
    ("larpcity-releases", "https://github.com/larpcity/larp/releases"),
    ("nvidia-driver", "https://www.nvidia.com/en-us/geforce/drivers/"),
];

/// The folder `nyxie.exe` runs from (its runtimes, the MFG ini), or the
/// launcher's own folder when nyxie.exe is not chosen yet.
fn runtime_root(state: &Launcher, config: &Config) -> PathBuf {
    process::runtime_dir(&config.paths.larp_exe).unwrap_or_else(|_| state.base.clone())
}

#[tauri::command]
async fn pc_checks(state: State<'_, Launcher>, config: Config, console: String, texture: String) -> Reply<Vec<pcsetup::Check>> {
    let root = runtime_root(&state, &config);
    async_runtime::spawn_blocking(move || pcsetup::run_checks(&config, &root, &console, &texture))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn pc_fix(state: State<'_, Launcher>, config: Config, id: String) -> Reply<String> {
    let root = runtime_root(&state, &config);
    let result = async_runtime::spawn_blocking(move || pcsetup::apply(&id, &config, &root))
        .await
        .map_err(|error| error.to_string())?;
    reply(result)
}

#[tauri::command]
fn find_saves(data_dir: PathBuf, extra: Option<PathBuf>) -> Vec<pcsetup::SaveSource> {
    pcsetup::find_saves(&data_dir, extra.as_deref())
}

#[tauri::command]
fn import_saves(state: State<'_, Launcher>, source: PathBuf, data_dir: PathBuf) -> Reply<String> {
    // Match start_process's lock order and hold both locks through the swap.
    let _operation = state
        .operations
        .try_lock()
        .map_err(|_| "Another launcher operation is in progress".to_owned())?;
    let _settings = state.settings_io.lock().unwrap();
    if state.runner.busy() {
        return Err("Stop the current operation before importing saves.".into());
    }
    reply(save_import::import_saves(&source, &data_dir))
}

#[tauri::command]
fn open_link(name: String) -> Reply<()> {
    reply((|| {
        let url = COMMUNITY_LINKS
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, url)| *url)
            .context("Unknown link")?;
        let explorer = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .context("The Windows folder could not be located")?
            .join("explorer.exe");
        process::command(explorer)
            .arg(url)
            .spawn()
            .context("Opening the link in your browser")?;
        Ok(())
    })())
}

#[tauri::command]
fn list_mods(larp_exe: PathBuf) -> Reply<mods::ModsState> {
    reply(mods::list(&larp_exe))
}

#[tauri::command]
fn toggle_mod(larp_exe: PathBuf, file_name: String, enable: bool) -> Reply<mods::ModsState> {
    reply(mods::toggle(&larp_exe, &file_name, enable))
}

#[tauri::command]
fn open_mods_folder(larp_exe: PathBuf) -> Reply<()> {
    reply(mods::open_folder(&larp_exe))
}

#[tauri::command]
fn open_ultrawide_ini(larp_exe: PathBuf) -> Reply<()> {
    reply(mods::open_ultrawide(&larp_exe))
}

#[tauri::command]
fn open_logs(state: State<'_, Launcher>) -> Reply<()> {
    reply((|| {
        let logs = state.base.join("logs");
        fs::create_dir_all(&logs).context("Creating the logs folder")?;
        let explorer = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .context("The Windows folder could not be located")?
            .join("explorer.exe");
        process::command(explorer)
            .arg(logs)
            .spawn()
            .context("Opening the logs folder")?;
        Ok(())
    })())
}

/// The build's identity (`build.rs`), kept in the executable as
/// `NYXIE-BUILD-ID:<id>;` for scripts/build-release.ps1 to check.
#[used]
static BUILD_ID: &str = concat!("NYXIE-BUILD-ID:", env!("NYXIE_BUILD_ID"), ";");

fn main() {
    std::hint::black_box(BUILD_ID);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            updater::cleanup_old_launcher();
            // Nyxie is portable: every writable path hangs off the folder the
            // launcher was started from, never the per-user app-data dirs.
            let base = std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(Path::to_owned))
                .unwrap_or_else(|| PathBuf::from("."));
            let webview_data = base.join("webview");
            fs::create_dir_all(&webview_data)?;
            #[cfg(windows)]
            {
                let stamp_name = format!(
                    ".icon-emerald-{}",
                    option_env!("NYXIE_BUILD_ID").unwrap_or("dev")
                );
                let stamp_path = webview_data.join(stamp_name);
                if !stamp_path.is_file() {
                    let _ = fs::write(&stamp_path, b"1");
                    // Notify Explorer once per build so a previous launcher icon at the same path clears.
                    unsafe {
                        windows::Win32::UI::Shell::SHChangeNotify(
                            windows::Win32::UI::Shell::SHCNE_ASSOCCHANGED,
                            windows::Win32::UI::Shell::SHCNF_IDLIST
                                | windows::Win32::UI::Shell::SHCNF_FLUSHNOWAIT,
                            None,
                            None,
                        );
                    }
                }
            }
            app.manage(Launcher {
                base,
                operations: Arc::default(),
                settings_io: Arc::default(),
                runner: process::Runner::default(),
            });
            let window = &app.config().app.windows[0];
            tauri::WebviewWindowBuilder::from_config(app, window)?
                .data_directory(webview_data)
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::CloseRequested { .. }) {
                let _ = window.state::<Launcher>().runner.stop();
            }
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            hardware_info,
            read_game_artwork,
            cache_telemetry,
            check_path,
            save_config,
            load_settings,
            save_settings,
            load_bindings,
            save_bindings,
            reset_bindings,
            start_process,
            stop_process,
            runtime_status,
            install_runtimes,
            import_runtime,
            check_update,
            install_update,
            open_logs,
            open_link,
            pc_checks,
            pc_fix,
            find_saves,
            import_saves,
            list_mods,
            toggle_mod,
            open_mods_folder,
            open_ultrawide_ini,
        ])
        .run(tauri::generate_context!())
        .expect("Nyxie Launcher failed to start");
}
