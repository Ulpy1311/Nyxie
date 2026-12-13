//! AMD Radeon Anti-Lag 2 DX12 driver extension (`ffx_antilag2_dx12.h`, MIT ABI).
//!
//! Queries `IAmdExtAntiLagApi` directly from the AMD display driver (`amdxc64.dll` via
//! `AmdExtD3DCreateInterface`) with zero external binary dependencies. Only activates on AMD
//! GPUs (`vendor_id == 0x1002`); calls `UpdateAntiLagState(nullptr)` before each game tick's
//! input poll when enabled.

use std::ffi::{CStr, c_void};
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, AtomicU64, Ordering::Relaxed};
use std::sync::{Mutex, OnceLock};

use windows::Win32::Graphics::Direct3D12::ID3D12Device;
use windows::core::{GUID, HRESULT, Interface};

/// `MIDL_INTERFACE("44085fbe-e839-40c5-bf38-0ebc5ab4d0a6") IAmdExtAntiLagApi : public IUnknown`
const IID_AMD_EXT_ANTI_LAG_API: GUID =
    GUID::from_u128(0x44085fbe_e839_40c5_bf38_0ebc5ab4d0a6);

const E_MODE_ENABLED: u32 = 1;
const E_MODE_DISABLED: u32 = 2;

#[repr(C)]
struct ApiDataV1 {
    ui_size: u32,
    ui_version: u32,
    e_mode: u32,
    s_control_str: *const u8,
    ui_control_str_len: u32,
    max_fps: u32,
}

#[repr(C)]
struct ApiDataV2 {
    ui_size: u32,
    ui_version: u32,
    flags: u32,
    ii_frame_idx: u64,
    reserved: [u64; 19],
}

const _: () = {
    assert!(size_of::<ApiDataV1>() == 32);
    assert!(size_of::<ApiDataV2>() == 176);
};

#[repr(C)]
struct IAmdExtAntiLagApiVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
    update_anti_lag_state: unsafe extern "system" fn(*mut c_void, *mut c_void) -> HRESULT,
}

struct Handle(*mut c_void);
// SAFETY: Driver extension COM object stays valid for the lifetime of the D3D12 device.
unsafe impl Send for Handle {}
unsafe impl Sync for Handle {}

static WANTED: AtomicU8 = AtomicU8::new(0); // 0 off (default until opted in on AMD), 1 on
static GIVEN_ON: AtomicBool = AtomicBool::new(false);
static GIVEN_FPS: AtomicU32 = AtomicU32::new(0);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static CALLS: AtomicU64 = AtomicU64::new(0);
static DEVICE_AMD: AtomicBool = AtomicBool::new(false);
static API: OnceLock<Result<Handle, String>> = OnceLock::new();
static UPDATE_LOCK: Mutex<()> = Mutex::new(());

fn update_state(iface: *mut c_void, data: *mut c_void) -> HRESULT {
    // SAFETY: `iface` is a live `IAmdExtAntiLagApi*` whose slot 3 is `UpdateAntiLagState`.
    unsafe {
        let vtbl = *(iface as *const *const IAmdExtAntiLagApiVtbl);
        ((*vtbl).update_anti_lag_state)(iface, data)
    }
}

pub(crate) fn init(device: &ID3D12Device) {
    DEVICE_AMD.store(true, Relaxed);
    let _ = API.get_or_init(|| {
        use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

        type CreateFn = unsafe extern "C" fn(
            *mut c_void,
            *const GUID,
            *mut *mut c_void,
        ) -> i32;

        // SAFETY: queries AMD driver module loaded into this process by D3D12.
        let module = unsafe { GetModuleHandleA(c"amdxc64.dll".as_ptr().cast()) };
        if module.is_null() {
            return Err("amdxc64.dll not loaded in process".to_owned());
        }
        let proc_name: &CStr = c"AmdExtD3DCreateInterface";
        // SAFETY: live module and terminated ASCII symbol name.
        let addr = unsafe { GetProcAddress(module, proc_name.as_ptr().cast()) };
        let Some(func) = addr else {
            return Err("amdxc64.dll lacks AmdExtD3DCreateInterface".to_owned());
        };
        // SAFETY: exact factory signature from AMD GPUOpen AntiLag2 SDK (`ffx_antilag2_dx12.h`).
        let create: CreateFn = unsafe { std::mem::transmute(func as usize) };
        let mut iface: *mut c_void = std::ptr::null_mut();
        // SAFETY: valid ID3D12Device pointer and IID_IAmdExtAntiLagApi.
        let hr = unsafe { create(device.as_raw(), &IID_AMD_EXT_ANTI_LAG_API, &mut iface) };
        if hr != 0 || iface.is_null() {
            return Err(format!("AmdExtD3DCreateInterface failed ({hr:#x}; update Adrenalin driver)"));
        }

        let mut init_data = ApiDataV1 {
            ui_size: size_of::<ApiDataV1>() as u32,
            ui_version: 1,
            e_mode: E_MODE_DISABLED,
            s_control_str: std::ptr::null(),
            ui_control_str_len: 0,
            max_fps: 0,
        };
        let hr_init = update_state(iface, (&raw mut init_data).cast());
        if hr_init.is_err() {
            // SAFETY: valid COM IUnknown pointer with slot 2 Release.
            unsafe {
                let vtbl = *(iface as *const *const IAmdExtAntiLagApiVtbl);
                ((*vtbl).release)(iface);
            }
            return Err(format!("Anti-Lag 2 initial UpdateAntiLagState failed ({:#x})", hr_init.0));
        }
        tracing::info!("AMD Anti-Lag 2: DX12 driver extension ready (amdxc64.dll)");
        Ok(Handle(iface))
    });
}

/// Sets AMD Anti-Lag 2 mode (`0` off, non-zero on).
pub fn set(mode: u8) {
    WANTED.store(u8::from(mode != 0), Relaxed);
}

#[allow(dead_code)]
pub(crate) fn is_enabled() -> bool {
    DEVICE_AMD.load(Relaxed) && WANTED.load(Relaxed) != 0 && matches!(API.get(), Some(Ok(_)))
}

pub(crate) fn overlay_summary() -> &'static str {
    if !DEVICE_AMD.load(Relaxed) || WANTED.load(Relaxed) == 0 {
        return "";
    }
    if ACTIVE.load(Relaxed) {
        "Anti-Lag 2"
    } else if matches!(API.get(), Some(Err(_))) {
        "Anti-Lag 2 N/A"
    } else {
        "Anti-Lag 2 (Wait)"
    }
}

/// Invoked on the game's update thread immediately before input polling.
pub(crate) fn tick_begin(max_fps: u32) {
    if !DEVICE_AMD.load(Relaxed) {
        return;
    }
    let Some(Ok(handle)) = API.get() else {
        return;
    };
    let want_on = WANTED.load(Relaxed) != 0;
    let _guard = UPDATE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if GIVEN_ON.load(Relaxed) != want_on || GIVEN_FPS.load(Relaxed) != max_fps {
        let mut data = ApiDataV1 {
            ui_size: size_of::<ApiDataV1>() as u32,
            ui_version: 1,
            e_mode: if want_on { E_MODE_ENABLED } else { E_MODE_DISABLED },
            s_control_str: std::ptr::null(),
            ui_control_str_len: 0,
            max_fps,
        };
        let hr = update_state(handle.0, (&raw mut data).cast());
        if hr.0 == 0 || hr.0 == 1 {
            GIVEN_ON.store(want_on, Relaxed);
            GIVEN_FPS.store(max_fps, Relaxed);
            ACTIVE.store(want_on, Relaxed);
            tracing::info!(enabled = want_on, max_fps, "AMD Anti-Lag 2: state updated");
        }
    }
    if want_on {
        let _ = update_state(handle.0, std::ptr::null_mut());
        CALLS.fetch_add(1, Relaxed);
    }
}

/// Optional frame-gen synchronization markers when FSR Frame Gen is active alongside Anti-Lag 2.
#[allow(dead_code)]
pub(crate) fn set_fg_frame_type(interpolated: bool) {
    if !ACTIVE.load(Relaxed) {
        return;
    }
    let Some(Ok(handle)) = API.get() else {
        return;
    };
    let mut data = ApiDataV2 {
        ui_size: size_of::<ApiDataV2>() as u32,
        ui_version: 2,
        flags: 0x04 | if interpolated { 0x08 } else { 0x00 },
        ii_frame_idx: 0,
        reserved: [0; 19],
    };
    let _ = update_state(handle.0, (&raw mut data).cast());
}

pub fn status() -> String {
    if WANTED.load(Relaxed) == 0 {
        return String::new();
    }
    if !DEVICE_AMD.load(Relaxed) {
        return "Requires an AMD Radeon GPU (disabled on this adapter).".to_owned();
    }
    match API.get() {
        Some(Err(why)) => format!("Unavailable: {why}"),
        Some(Ok(_)) if ACTIVE.load(Relaxed) => "Active via amdxc64.dll DX12 extension.".to_owned(),
        _ => "Given to driver at the next game tick.".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn antilag_abi_struct_sizes_match_sdk() {
        assert_eq!(size_of::<ApiDataV1>(), 32);
        assert_eq!(size_of::<ApiDataV2>(), 176);
        assert_eq!(
            IID_AMD_EXT_ANTI_LAG_API,
            GUID::from_u128(0x44085fbe_e839_40c5_bf38_0ebc5ab4d0a6)
        );
    }
}
