//! Standalone Intel Xe Low Latency (`libxell.dll`) support when Intel XeSS Frame
//! Generation (`crate::xefg`) is not already managing XeLL on its proxy swap chain.

use std::ffi::{CStr, c_void};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering::Relaxed};
use std::sync::{Mutex, OnceLock};

use windows::Win32::Graphics::Direct3D12::ID3D12Device;
use windows::core::Interface;

const SUCCESS: i32 = 0;
const XELL_SIMULATION_START: u32 = 0;
const XELL_SIMULATION_END: u32 = 1;
const XELL_RENDERSUBMIT_START: u32 = 2;
const XELL_RENDERSUBMIT_END: u32 = 3;
const XELL_PRESENT_START: u32 = 4;
const XELL_PRESENT_END: u32 = 5;

#[repr(C)]
struct SleepParams {
    minimum_interval_us: u32,
    bits: u32,
}

struct Api {
    create: unsafe extern "C" fn(*mut c_void, *mut *mut c_void) -> i32,
    set_sleep_mode: unsafe extern "C" fn(*mut c_void, *const SleepParams) -> i32,
    sleep: unsafe extern "C" fn(*mut c_void, u32) -> i32,
    marker: unsafe extern "C" fn(*mut c_void, u32, u32) -> i32,
}

struct Context(*mut c_void);
// SAFETY: XeLL context pointer is synchronized by `LOCK` and initialized once on the host device.
unsafe impl Send for Context {}
unsafe impl Sync for Context {}

static DEVICE_INTEL: AtomicBool = AtomicBool::new(false);
static WANTED: AtomicU8 = AtomicU8::new(0);
static GIVEN: AtomicBool = AtomicBool::new(false);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static FRAME_SEQ: AtomicU64 = AtomicU64::new(0);
static CURRENT_TICK: AtomicU64 = AtomicU64::new(0);
static CTX: OnceLock<Result<Context, String>> = OnceLock::new();
static API: OnceLock<Result<Api, String>> = OnceLock::new();
static LOCK: Mutex<()> = Mutex::new(());

fn load_api() -> Result<Api, String> {
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LOAD_WITH_ALTERED_SEARCH_PATH, LoadLibraryExW,
    };
    let dir = crate::xefg::resolve_xess_dir()?;
    let dll = dir.join("libxell.dll");
    if !dll.is_file() {
        return Err(format!("libxell.dll not found in {}", dir.display()));
    }
    let wide: Vec<u16> = dll.to_string_lossy().encode_utf16().chain([0]).collect();
    // SAFETY: terminated UTF-16 DLL path.
    let module = unsafe { LoadLibraryExW(wide.as_ptr(), null_mut(), LOAD_WITH_ALTERED_SEARCH_PATH) };
    if module.is_null() {
        return Err(format!("could not load {}", dll.display()));
    }
    let find = |name: &CStr| -> Result<usize, String> {
        // SAFETY: valid DLL handle and terminated ASCII symbol name.
        unsafe { GetProcAddress(module, name.as_ptr().cast()) }
            .map(|f| f as usize)
            .ok_or_else(|| format!("libxell.dll lacks {}", name.to_string_lossy()))
    };
    macro_rules! f {
        ($n:literal) => {
            // SAFETY: exact function signature from Intel XeLL SDK (`xell.h`).
            unsafe { std::mem::transmute::<usize, _>(find($n)?) }
        };
    }
    Ok(Api {
        create: f!(c"xellD3D12CreateContext"),
        set_sleep_mode: f!(c"xellSetSleepMode"),
        sleep: f!(c"xellSleep"),
        marker: f!(c"xellAddMarkerData"),
    })
}

pub(crate) fn init(device: &ID3D12Device, vendor_id: u32) {
    DEVICE_INTEL.store(vendor_id == 0x8086, Relaxed);
    if vendor_id != 0x8086 || crate::xefg::on() {
        return;
    }
    let _ = CTX.get_or_init(|| {
        let api = API.get_or_init(load_api).as_ref().map_err(Clone::clone)?;
        let mut ctx = null_mut();
        // SAFETY: live D3D12 device and writable output pointer.
        let code = unsafe { (api.create)(device.as_raw(), &mut ctx) };
        if code != SUCCESS || ctx.is_null() {
            return Err(format!("xellD3D12CreateContext failed ({code})"));
        }
        // SAFETY: newly created context, initially off until `WANTED` turns it on.
        unsafe { (api.set_sleep_mode)(ctx, &SleepParams { minimum_interval_us: 0, bits: 0 }) };
        tracing::info!("Intel XeLL: standalone low-latency context initialized (libxell.dll)");
        Ok(Context(ctx))
    });
}

pub fn set(mode: u8) {
    WANTED.store(u8::from(mode != 0), Relaxed);
}

fn ready_ctx() -> Option<(&'static Api, *mut c_void)> {
    if crate::xefg::on() || !DEVICE_INTEL.load(Relaxed) {
        return None;
    }
    let api = API.get()?.as_ref().ok()?;
    let ctx = CTX.get()?.as_ref().ok()?;
    let want_on = WANTED.load(Relaxed) != 0;
    if GIVEN.load(Relaxed) != want_on {
        let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if GIVEN.load(Relaxed) != want_on {
            // SAFETY: valid XeLL context.
            let code = unsafe {
                (api.set_sleep_mode)(
                    ctx.0,
                    &SleepParams {
                        minimum_interval_us: 0,
                        bits: u32::from(want_on),
                    },
                )
            };
            GIVEN.store(want_on, Relaxed);
            ACTIVE.store(want_on && code == SUCCESS, Relaxed);
        }
    }
    if !ACTIVE.load(Relaxed) {
        return None;
    }
    Some((api, ctx.0))
}

pub(crate) fn tick_begin() {
    let Some((api, ctx)) = ready_ctx() else {
        return;
    };
    let id = (FRAME_SEQ.fetch_add(1, Relaxed) + 1) as u32;
    CURRENT_TICK.store(u64::from(id), Relaxed);
    // SAFETY: live XeLL context and monotonic frame id.
    unsafe {
        (api.sleep)(ctx, id);
        (api.marker)(ctx, id, XELL_SIMULATION_START);
    }
}

pub(crate) fn tick_end() {
    let id = CURRENT_TICK.swap(0, Relaxed) as u32;
    if id == 0 {
        return;
    }
    if let Some((api, ctx)) = ready_ctx() {
        // SAFETY: live XeLL context and matching tick frame id.
        unsafe { (api.marker)(ctx, id, XELL_SIMULATION_END) };
    }
}

pub(crate) fn present_begin() -> u32 {
    let Some((api, ctx)) = ready_ctx() else {
        return 0;
    };
    let id = (FRAME_SEQ.load(Relaxed).max(1)) as u32;
    // SAFETY: live XeLL context.
    unsafe {
        (api.marker)(ctx, id, XELL_RENDERSUBMIT_START);
        (api.marker)(ctx, id, XELL_RENDERSUBMIT_END);
        (api.marker)(ctx, id, XELL_PRESENT_START);
    }
    id
}

pub(crate) fn present_end(id: u32) {
    if id == 0 {
        return;
    }
    if let Some((api, ctx)) = ready_ctx() {
        // SAFETY: live XeLL context.
        unsafe { (api.marker)(ctx, id, XELL_PRESENT_END) };
    }
}

pub(crate) fn overlay_summary() -> &'static str {
    if crate::xefg::on() {
        return "";
    }
    if !DEVICE_INTEL.load(Relaxed) || WANTED.load(Relaxed) == 0 {
        return "";
    }
    if ACTIVE.load(Relaxed) {
        "Intel XeLL"
    } else if matches!(CTX.get(), Some(Err(_))) {
        "XeLL N/A"
    } else {
        "XeLL (Wait)"
    }
}

pub fn status() -> String {
    if WANTED.load(Relaxed) == 0 {
        return String::new();
    }
    if crate::xefg::on() {
        return "Managed automatically by XeSS Frame Generation.".to_owned();
    }
    if !DEVICE_INTEL.load(Relaxed) {
        return "Requires an Intel Arc GPU (or XeSS Frame Gen).".to_owned();
    }
    match CTX.get() {
        Some(Err(why)) => format!("Unavailable: {why}"),
        Some(Ok(_)) if ACTIVE.load(Relaxed) => "Active via libxell.dll.".to_owned(),
        _ => "Given to driver at the next game tick.".to_owned(),
    }
}
