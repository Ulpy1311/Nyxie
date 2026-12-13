//! Real-time hardware sensor polling (NVML GPU temp/power/clocks, Win32 CPU clock
//! & system RAM, D3D12 adapter identity) for the F9 performance panel.
//! Rate-limited and invoked only from the background overlay worker thread while F9
//! is visible; unavailable sensors report `None` rather than synthetic values.

use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Debug, Default)]
pub(crate) struct AdapterMeta {
    pub name: String,
    pub short_name: String,
    pub vendor_id: u32,
    pub dedicated_vram: u64,
    pub rt_tier: &'static str,
}

static ADAPTER: OnceLock<AdapterMeta> = OnceLock::new();

pub(crate) fn set_adapter_meta(
    name: &str,
    vendor_id: u32,
    _device_id: u32,
    dedicated_vram: u64,
    rt_tier: &'static str,
) {
    let trimmed = name.trim_matches(['\0', ' ']).to_owned();
    let short_name = shorten_gpu_name(&trimmed);
    let _ = ADAPTER.set(AdapterMeta {
        name: trimmed,
        short_name,
        vendor_id,
        dedicated_vram,
        rt_tier,
    });
}

pub(crate) fn adapter_meta() -> Option<&'static AdapterMeta> {
    ADAPTER.get()
}

/// Optional runtime metadata supplied by the binary crate (loaded mod count & audio setup).
static EXTRA_META: Mutex<(usize, String)> = Mutex::new((0, String::new()));

pub fn set_runtime_meta(mods_loaded: usize, audio_desc: impl Into<String>) {
    let mut g = EXTRA_META.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    *g = (mods_loaded, audio_desc.into());
}

pub(crate) fn runtime_meta() -> (usize, String) {
    EXTRA_META.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}

pub(crate) fn shorten_gpu_name(raw: &str) -> String {
    let s = raw.trim_matches(['\0', ' ']);
    let s = s
        .strip_prefix("NVIDIA GeForce ")
        .or_else(|| s.strip_prefix("NVIDIA "))
        .or_else(|| s.strip_prefix("AMD Radeon(TM) "))
        .or_else(|| s.strip_prefix("AMD Radeon "))
        .or_else(|| s.strip_prefix("Intel(R) "))
        .unwrap_or(s);
    s.replace("(TM)", "")
        .replace("(R)", "")
        .strip_suffix(" Graphics")
        .unwrap_or(&s.replace("(TM)", "").replace("(R)", ""))
        .trim()
        .to_owned()
}

pub(crate) fn shorten_cpu_name(raw: &str) -> String {
    let s = raw
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let s = s
        .replace("(R)", "")
        .replace("(TM)", "")
        .replace("11th Gen ", "")
        .replace("12th Gen ", "")
        .replace("13th Gen ", "")
        .replace("14th Gen ", "")
        .replace("Intel Core ", "")
        .replace("AMD ", "");
    let s = s.split(" w/").next().unwrap_or(&s);
    let s = s.split(" @").next().unwrap_or(s);
    let mut out = s.trim();
    if let Some(pos) = out.rfind("-Core") {
        let head = out[..pos].trim_end();
        if let Some(idx) = head.rfind(' ') {
            out = head[..idx].trim();
        }
    } else if let Some(pos) = out.rfind(" Processor") {
        out = out[..pos].trim();
    }
    out.trim().to_owned()
}

#[derive(Clone, Debug, Default)]
pub(crate) struct LiveSensors {
    pub gpu_temp_c: Option<u32>,
    pub gpu_power_w: Option<f32>,
    pub gpu_clock_mhz: Option<u32>,
    pub mem_clock_mhz: Option<u32>,
    pub gpu_util_pct: Option<u32>,
    pub fan_pct: Option<u32>,
    pub cpu_name: String,
    pub cpu_mhz: Option<u32>,
    pub logical_cores: u32,
    pub physical_cores: u32,
    pub l1_cache_kb: u32,
    pub l2_cache_kb: u32,
    pub l3_cache_kb: u32,
    pub sys_ram_used: u64,
    pub sys_ram_total: u64,
}

#[cfg(windows)]
mod imp {
    use super::{ADAPTER, LiveSensors, shorten_cpu_name};
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use windows_sys::Win32::System::LibraryLoader::{
        GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
    };
    use windows_sys::Win32::System::Memory::{GetProcessHeap, HeapAlloc};
    use windows_sys::Win32::System::Registry::{
        HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ, RegCloseKey, RegOpenKeyExW,
        RegQueryValueExW,
    };
    use windows_sys::Win32::System::SystemInformation::{
        GetLogicalProcessorInformationEx, GetSystemInfo, GlobalMemoryStatusEx, MEMORYSTATUSEX,
        RelationAll, RelationCache, RelationProcessorCore, SYSTEM_INFO,
        SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX,
    };

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct ProcessorPowerInfo {
        number: u32,
        max_mhz: u32,
        current_mhz: u32,
        mhz_limit: u32,
        max_idle_state: u32,
        current_idle_state: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    struct NvmlApi {
        device: usize,
        get_temp: unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32,
        get_power: unsafe extern "C" fn(*mut c_void, *mut u32) -> i32,
        get_clock: unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32,
        get_util: unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32,
        get_fan: Option<unsafe extern "C" fn(*mut c_void, *mut u32) -> i32>,
    }

    type CallNtPowerInfoFn =
        unsafe extern "system" fn(i32, *const c_void, u32, *mut c_void, u32) -> i32;

    fn sys_library(name: &str) -> *mut c_void {
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: NUL-terminated ASCII/UTF-16 system DLL name.
        unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) }
    }

    fn proc_addr(module: *mut c_void, name: &[u8]) -> Option<usize> {
        if module.is_null() {
            return None;
        }
        // SAFETY: valid HMODULE and NUL-terminated ASCII symbol name.
        unsafe { GetProcAddress(module, name.as_ptr()) }.map(|f| f as usize)
    }

    fn nvml() -> Option<&'static NvmlApi> {
        static API: OnceLock<Option<NvmlApi>> = OnceLock::new();
        API.get_or_init(|| {
            if let Some(meta) = ADAPTER.get()
                && meta.vendor_id != 0x10de
            {
                return None;
            }
            let lib = sys_library("nvml.dll");
            let init: unsafe extern "C" fn() -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlInit_v2\0")?) };
            let get_count: unsafe extern "C" fn(*mut u32) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetCount_v2\0")?) };
            let get_by_index: unsafe extern "C" fn(u32, *mut *mut c_void) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetHandleByIndex_v2\0")?) };
            let get_name: unsafe extern "C" fn(*mut c_void, *mut u8, u32) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetName\0")?) };
            let get_temp: unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetTemperature\0")?) };
            let get_power: unsafe extern "C" fn(*mut c_void, *mut u32) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetPowerUsage\0")?) };
            let get_clock: unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetClockInfo\0")?) };
            let get_util: unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32 =
                unsafe { std::mem::transmute(proc_addr(lib, b"nvmlDeviceGetUtilizationRates\0")?) };
            let get_fan: Option<unsafe extern "C" fn(*mut c_void, *mut u32) -> i32> = proc_addr(
                lib,
                b"nvmlDeviceGetFanSpeed\0",
            )
            // SAFETY: symbol signature verified against nvml.h.
            .map(|p| unsafe { std::mem::transmute(p) });

            // SAFETY: C API init and count query.
            if unsafe { init() } != 0 {
                return None;
            }
            let mut count = 0u32;
            // SAFETY: valid out pointer.
            if unsafe { get_count(&mut count) } != 0 || count == 0 {
                return None;
            }
            let target_name = ADAPTER
                .get()
                .map(|m| m.name.to_ascii_lowercase())
                .unwrap_or_default();
            let mut chosen: *mut c_void = std::ptr::null_mut();
            for i in 0..count {
                let mut dev = std::ptr::null_mut();
                // SAFETY: valid index in range.
                if unsafe { get_by_index(i, &mut dev) } != 0 || dev.is_null() {
                    continue;
                }
                if chosen.is_null() {
                    chosen = dev;
                }
                let mut buf = [0u8; 96];
                // SAFETY: writable stack buffer for NVML device name.
                if unsafe { get_name(dev, buf.as_mut_ptr(), buf.len() as u32) } == 0 {
                    let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
                    let nvml_name = String::from_utf8_lossy(&buf[..end]).to_ascii_lowercase();
                    if !target_name.is_empty()
                        && (target_name.contains(&nvml_name) || nvml_name.contains(&target_name))
                    {
                        chosen = dev;
                        break;
                    }
                }
            }
            if chosen.is_null() {
                return None;
            }
            Some(NvmlApi {
                device: chosen as usize,
                get_temp,
                get_power,
                get_clock,
                get_util,
                get_fan,
            })
        })
        .as_ref()
    }

    type AdlAllocFn = unsafe extern "system" fn(i32) -> *mut c_void;

    unsafe extern "system" fn adl_alloc(size: i32) -> *mut c_void {
        // SAFETY: allocates zeroed memory from the process heap for ADL2 callbacks.
        unsafe { HeapAlloc(GetProcessHeap(), 8, size.max(1) as usize) }
    }

    #[repr(C)]
    #[derive(Default)]
    struct AdlPmActivity {
        i_size: i32,
        i_engine_clock: i32,
        i_memory_clock: i32,
        i_vddc: i32,
        i_activity_percent: i32,
        i_current_performance_level: i32,
        i_current_bus_speed: i32,
        i_current_bus_lanes: i32,
        i_maximum_bus_lanes: i32,
        i_reserved: i32,
    }

    struct AdlApi {
        context: usize,
        adapter: i32,
        temp_get: unsafe extern "C" fn(*mut c_void, i32, i32, *mut i32) -> i32,
        activity_get: unsafe extern "C" fn(*mut c_void, i32, *mut AdlPmActivity) -> i32,
        power_get: Option<unsafe extern "C" fn(*mut c_void, i32, i32, *mut i32) -> i32>,
    }

    fn adl2() -> Option<&'static AdlApi> {
        static API: OnceLock<Option<AdlApi>> = OnceLock::new();
        API.get_or_init(|| {
            let meta = ADAPTER.get()?;
            let lower = meta.short_name.to_ascii_lowercase();
            if !(lower.contains("radeon") || lower.contains("amd") || lower.contains("rx ")) {
                return None;
            }
            let lib = sys_library("atiadlxx.dll");
            if lib.is_null() {
                return None;
            }
            // SAFETY: symbol signatures verified against AMD ADL SDK headers.
            unsafe {
                let create: unsafe extern "C" fn(AdlAllocFn, i32, *mut *mut c_void) -> i32 =
                    std::mem::transmute(proc_addr(lib, b"ADL2_Main_Control_Create\0")?);
                let num_get: unsafe extern "C" fn(*mut c_void, *mut i32) -> i32 =
                    std::mem::transmute(proc_addr(lib, b"ADL2_Adapter_NumberOfAdapters_Get\0")?);
                let active_get: unsafe extern "C" fn(*mut c_void, i32, *mut i32) -> i32 =
                    std::mem::transmute(proc_addr(lib, b"ADL2_Adapter_Active_Get\0")?);
                let temp_get: unsafe extern "C" fn(*mut c_void, i32, i32, *mut i32) -> i32 =
                    std::mem::transmute(proc_addr(lib, b"ADL2_OverdriveN_Temperature_Get\0")?);
                let activity_get: unsafe extern "C" fn(*mut c_void, i32, *mut AdlPmActivity) -> i32 =
                    std::mem::transmute(proc_addr(lib, b"ADL2_Overdrive5_CurrentActivity_Get\0")?);
                let power_get: Option<unsafe extern "C" fn(*mut c_void, i32, i32, *mut i32) -> i32> =
                    proc_addr(lib, b"ADL2_Overdrive6_CurrentPower_Get\0").map(|p| std::mem::transmute(p));

                let mut ctx: *mut c_void = std::ptr::null_mut();
                if create(adl_alloc, 1, &mut ctx) != 0 || ctx.is_null() {
                    return None;
                }
                let mut count = 0i32;
                if num_get(ctx, &mut count) != 0 || count <= 0 {
                    return None;
                }
                let mut chosen = 0i32;
                for idx in 0..count {
                    let mut active = 0i32;
                    if active_get(ctx, idx, &mut active) == 0 && active != 0 {
                        chosen = idx;
                        break;
                    }
                }
                Some(AdlApi {
                    context: ctx as usize,
                    adapter: chosen,
                    temp_get,
                    activity_get,
                    power_get,
                })
            }
        })
        .as_ref()
    }

    #[derive(Clone)]
    struct CpuIdentity {
        short_name: String,
        logical_cores: u32,
        physical_cores: u32,
        l1_cache_kb: u32,
        l2_cache_kb: u32,
        l3_cache_kb: u32,
    }

    fn cpu_caches_and_cores(logical: u32) -> (u32, u32, u32, u32) {
        use std::collections::BTreeSet;
        let mut len = 0u32;
        // SAFETY: probe buffer size with null pointer.
        unsafe { GetLogicalProcessorInformationEx(RelationAll, std::ptr::null_mut(), &mut len) };
        if len == 0 {
            return (logical, 0, 0, 0);
        }
        let words = (len as usize).div_ceil(size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>());
        let mut buf: Vec<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX> =
            vec![unsafe { std::mem::zeroed() }; words + 2];
        let mut bytes = (buf.len() * size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>()) as u32;
        // SAFETY: aligned buffer of `bytes`.
        if unsafe { GetLogicalProcessorInformationEx(RelationAll, buf.as_mut_ptr(), &mut bytes) } == 0 {
            return (logical, 0, 0, 0);
        }
        let base = buf.as_ptr().cast::<u8>();
        let end = bytes as usize;
        let mut off = 0usize;
        let mut phys = 0u32;
        let mut seen = BTreeSet::new();
        let (mut l1, mut l2, mut l3) = (0u64, 0u64, 0u64);
        while off + 8 <= end {
            // SAFETY: bounds checked above.
            let rec = unsafe { &*(base.add(off).cast::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>()) };
            let sz = rec.Size as usize;
            if sz < 8 || off + sz > end {
                break;
            }
            if rec.Relationship == RelationProcessorCore {
                phys += 1;
            } else if rec.Relationship == RelationCache {
                // SAFETY: matching Relationship == RelationCache.
                let cache = unsafe { &rec.Anonymous.Cache };
                // SAFETY: valid GroupMask union member for cache descriptor.
                let mask = unsafe { cache.Anonymous.GroupMask };
                if seen.insert((cache.Level, cache.Type, mask.Group, mask.Mask)) {
                    match cache.Level {
                        1 => l1 += u64::from(cache.CacheSize),
                        2 => l2 += u64::from(cache.CacheSize),
                        3 => l3 += u64::from(cache.CacheSize),
                        _ => {}
                    }
                }
            }
            off += sz;
        }
        (
            if phys > 0 { phys } else { logical },
            (l1 / 1024) as u32,
            (l2 / 1024) as u32,
            (l3 / 1024) as u32,
        )
    }

    fn cpu_identity() -> CpuIdentity {
        static INFO: OnceLock<CpuIdentity> = OnceLock::new();
        INFO.get_or_init(|| {
            let mut si: SYSTEM_INFO = unsafe { std::mem::zeroed() };
            // SAFETY: plain out struct.
            unsafe { GetSystemInfo(&mut si) };
            let cores = si.dwNumberOfProcessors.max(1);
            let (physical_cores, l1_cache_kb, l2_cache_kb, l3_cache_kb) = cpu_caches_and_cores(cores);

            let key_path: Vec<u16> = "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0\0"
                .encode_utf16()
                .collect();
            let val_name: Vec<u16> = "ProcessorNameString\0".encode_utf16().collect();
            let mut hkey = std::ptr::null_mut();
            let mut brand = String::new();
            // SAFETY: read-only HKLM registry lookup.
            if unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, key_path.as_ptr(), 0, KEY_READ, &mut hkey) } == 0 {
                let mut ty = 0u32;
                let mut bytes = 512u32;
                let mut buf = [0u16; 256];
                // SAFETY: stack buffer matches `bytes`.
                if unsafe {
                    RegQueryValueExW(
                        hkey,
                        val_name.as_ptr(),
                        std::ptr::null_mut(),
                        &mut ty,
                        buf.as_mut_ptr().cast(),
                        &mut bytes,
                    )
                } == 0
                    && ty == REG_SZ
                {
                    let len = (bytes as usize / 2).min(buf.len());
                    brand = String::from_utf16_lossy(&buf[..len])
                        .trim_matches(['\0', ' '])
                        .to_owned();
                }
                // SAFETY: closing opened registry key.
                unsafe { RegCloseKey(hkey) };
            }
            let short_name = if brand.is_empty() {
                format!("{cores}T CPU")
            } else {
                shorten_cpu_name(&brand)
            };
            CpuIdentity {
                short_name,
                logical_cores: cores,
                physical_cores,
                l1_cache_kb,
                l2_cache_kb,
                l3_cache_kb,
            }
        })
        .clone()
    }

    fn cpu_clocks(cores: u32) -> Option<u32> {
        static FN: OnceLock<Option<CallNtPowerInfoFn>> = OnceLock::new();
        let call = *FN.get_or_init(|| {
            let lib = sys_library("powrprof.dll");
            let addr = proc_addr(lib, b"CallNtPowerInformation\0")?;
            // SAFETY: Windows API signature match.
            Some(unsafe { std::mem::transmute::<usize, CallNtPowerInfoFn>(addr) })
        })
        .as_ref()?;
        let n = (cores as usize).clamp(1, 256);
        let mut info = vec![ProcessorPowerInfo::default(); n];
        let bytes = (n * size_of::<ProcessorPowerInfo>()) as u32;
        // ProcessorInformation = 11
        // SAFETY: writable array of ProcessorPowerInfo.
        let status = unsafe { call(11, std::ptr::null(), 0, info.as_mut_ptr().cast(), bytes) };
        if status != 0 {
            return None;
        }
        info.iter().map(|c| c.current_mhz).max().filter(|&v| v > 0)
    }

    pub(super) fn read_now() -> LiveSensors {
        let cpu = cpu_identity();
        let cpu_mhz = cpu_clocks(cpu.logical_cores);

        let mut mem = MEMORYSTATUSEX {
            dwLength: size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        // SAFETY: initialized `dwLength`.
        let (sys_ram_used, sys_ram_total) = if unsafe { GlobalMemoryStatusEx(&mut mem) } != 0 {
            (mem.ullTotalPhys.saturating_sub(mem.ullAvailPhys), mem.ullTotalPhys)
        } else {
            (0, 0)
        };

        let mut s = LiveSensors {
            cpu_name: cpu.short_name,
            cpu_mhz,
            logical_cores: cpu.logical_cores,
            physical_cores: cpu.physical_cores,
            l1_cache_kb: cpu.l1_cache_kb,
            l2_cache_kb: cpu.l2_cache_kb,
            l3_cache_kb: cpu.l3_cache_kb,
            sys_ram_used,
            sys_ram_total,
            ..Default::default()
        };

        if let Some(n) = nvml() {
            let dev = n.device as *mut c_void;
            let mut val = 0u32;
            // SAFETY: live NVML handle and valid out pointers.
            unsafe {
                if (n.get_temp)(dev, 0, &mut val) == 0 {
                    s.gpu_temp_c = Some(val);
                }
                if (n.get_power)(dev, &mut val) == 0 && val > 0 {
                    s.gpu_power_w = Some(val as f32 / 1000.0);
                }
                if (n.get_clock)(dev, 0, &mut val) == 0 && val > 0 {
                    s.gpu_clock_mhz = Some(val);
                }
                if (n.get_clock)(dev, 2, &mut val) == 0 && val > 0 {
                    s.mem_clock_mhz = Some(val);
                }
                let mut util = NvmlUtilization::default();
                if (n.get_util)(dev, &mut util) == 0 {
                    s.gpu_util_pct = Some(util.gpu.min(100));
                }
                if let Some(get_fan) = n.get_fan {
                    let mut fan = 0u32;
                    if get_fan(dev, &mut fan) == 0 {
                        s.fan_pct = Some(fan.min(100));
                    }
                }
            }
        } else if let Some(a) = adl2() {
            let ctx = a.context as *mut c_void;
            // SAFETY: live ADL2 context handle and stack out structs.
            unsafe {
                let mut temp_mdeg = 0i32;
                if (a.temp_get)(ctx, a.adapter, 1, &mut temp_mdeg) == 0 && temp_mdeg > 0 {
                    s.gpu_temp_c = Some((temp_mdeg / 1000) as u32);
                }
                let mut act = AdlPmActivity {
                    i_size: size_of::<AdlPmActivity>() as i32,
                    ..Default::default()
                };
                if (a.activity_get)(ctx, a.adapter, &mut act) == 0 {
                    if act.i_engine_clock > 0 {
                        s.gpu_clock_mhz = Some((act.i_engine_clock / 100) as u32);
                    }
                    if act.i_memory_clock > 0 {
                        s.mem_clock_mhz = Some((act.i_memory_clock / 100) as u32);
                    }
                    if act.i_activity_percent >= 0 {
                        s.gpu_util_pct = Some((act.i_activity_percent as u32).min(100));
                    }
                }
                if let Some(pwr_fn) = a.power_get {
                    let mut pwr_q8 = 0i32;
                    if pwr_fn(ctx, a.adapter, 0, &mut pwr_q8) == 0 && pwr_q8 > 0 {
                        s.gpu_power_w = Some(pwr_q8 as f32 / 256.0);
                    }
                }
            }
        }

        s
    }
}

#[cfg(not(windows))]
mod imp {
    use super::LiveSensors;
    pub(super) fn read_now() -> LiveSensors {
        LiveSensors::default()
    }
}

pub(crate) fn snapshot() -> LiveSensors {
    static CACHE: Mutex<Option<(Instant, LiveSensors)>> = Mutex::new(None);
    let mut g = CACHE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let now = Instant::now();
    if let Some((at, ref sensors)) = *g
        && now.duration_since(at) < Duration::from_millis(500)
    {
        return sensors.clone();
    }
    let fresh = imp::read_now();
    *g = Some((now, fresh.clone()));
    fresh
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_and_cpu_names_shorten_cleanly() {
        assert_eq!(shorten_gpu_name("NVIDIA GeForce RTX 5060 Ti"), "RTX 5060 Ti");
        assert_eq!(shorten_gpu_name("AMD Radeon RX 7900 XTX"), "RX 7900 XTX");
        assert_eq!(shorten_gpu_name("Intel(R) Arc(TM) B580 Graphics"), "Arc B580");
        assert_eq!(
            shorten_cpu_name("AMD Ryzen 7 7800X3D 8-Core Processor"),
            "Ryzen 7 7800X3D"
        );
        assert_eq!(
            shorten_cpu_name("13th Gen Intel(R) Core(TM) i9-13900K"),
            "i9-13900K"
        );
    }

    #[test]
    fn system_sensor_snapshot_runs_safely() {
        let s = snapshot();
        assert!(s.logical_cores >= 1 || cfg!(not(windows)));
    }
}
