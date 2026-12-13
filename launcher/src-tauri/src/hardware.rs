use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    pub gpu: Option<String>,
    vram_bytes: Option<usize>,
    vendor_id: u32,
    device_id: u32,
    rtx_gen: Option<u8>,
    nvidia_driver: Option<String>,
    cpu_name: Option<String>,
    logical_cores: usize,
    physical_cores: usize,
    p_cores: usize,
    e_cores: usize,
    l1_cache_kb: u32,
    l2_cache_kb: u32,
    l3_cache_kb: u32,
    gpu_vendor: String,
    gpu_arch: String,
    gpu_tier: u8,
    amd_rdna_gen: Option<u8>,
    intel_arc_gen: Option<u8>,
    supports_dxr: bool,
    supports_dlss: bool,
    supports_native_dlss_fg: bool,
    supports_antilag2: bool,
    supports_xell: bool,
    total_ram_bytes: Option<u64>,
    monitor_width: Option<u32>,
    monitor_height: Option<u32>,
    monitor_hz: Option<u32>,
    os: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GpuClassification {
    pub gpu_vendor: &'static str,
    pub gpu_arch: String,
    pub gpu_tier: u8,
    pub amd_rdna_gen: Option<u8>,
    pub intel_arc_gen: Option<u8>,
    pub supports_dxr: bool,
    pub supports_dlss: bool,
    pub supports_native_dlss_fg: bool,
    pub supports_antilag2: bool,
    pub supports_xell: bool,
}

fn first_u32_after(upper: &str, token: &str) -> Option<u32> {
    let after = upper.split(token).nth(1)?;
    let digits: String = after
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

pub fn parse_amd_rdna_gen(vendor_id: u32, gpu_name: Option<&str>) -> Option<u8> {
    if vendor_id != 0x1002 {
        return None;
    }
    let upper = gpu_name?.to_ascii_uppercase();
    if let Some(num) = first_u32_after(&upper, "RX") {
        return match num {
            9000..=9999 => Some(4),
            7000..=8999 => Some(3),
            6000..=6999 => Some(2),
            5000..=5999 => Some(1),
            _ => None,
        };
    }
    if upper.contains("890M") || upper.contains("880M") || upper.contains("780M") || upper.contains("760M") {
        return Some(3);
    }
    if upper.contains("680M") || upper.contains("660M") {
        return Some(2);
    }
    None
}

pub fn parse_intel_arc_gen(vendor_id: u32, gpu_name: Option<&str>) -> Option<u8> {
    if vendor_id != 0x8086 {
        return None;
    }
    let upper = gpu_name?.to_ascii_uppercase();
    if upper.contains("ARC") {
        if let Some(after) = upper.split("ARC").nth(1) {
            if after.contains("B5") || after.contains("B3") || after.contains("B7") || after.contains(" 140V") || after.contains(" 130V") {
                return Some(2);
            }
            if after.contains("A7") || after.contains("A5") || after.contains("A3") {
                return Some(1);
            }
        }
        return Some(1);
    }
    None
}

/// TechPowerUp-calibrated GPU architecture, DXR/upscaler/frame-gen/low-latency capability,
/// and performance tiering (`1`=entry, `2`=mainstream, `3`=performance, `4`=enthusiast).
pub fn classify_gpu(vendor_id: u32, gpu_name: Option<&str>, vram_bytes: Option<usize>) -> GpuClassification {
    let vram_gb = vram_bytes.map_or(0, |b| b / (1024 * 1024 * 1024));
    let upper = gpu_name.unwrap_or_default().to_ascii_uppercase();
    let rtx_gen = parse_rtx_gen(vendor_id, gpu_name);
    let amd_rdna_gen = parse_amd_rdna_gen(vendor_id, gpu_name);
    let intel_arc_gen = parse_intel_arc_gen(vendor_id, gpu_name);

    match vendor_id {
        0x10de => {
            if let Some(rtx) = rtx_gen {
                let model = first_u32_after(&upper, "RTX").unwrap_or(0);
                let tier = if vram_gb >= 16 || model % 100 >= 80 || matches!(model, 3090 | 3095) {
                    4
                } else if (model % 100 >= 70 && vram_gb >= 8)
                    || (model == 5060 && upper.contains("TI") && vram_gb >= 15)
                    || (model == 4060 && upper.contains("TI") && vram_gb >= 15)
                    || (model == 3060 && !upper.contains("MOBILE") && vram_gb >= 11)
                    || model == 2080
                {
                    if model % 100 >= 70 || (upper.contains("TI") && vram_gb >= 15) {
                        3
                    } else {
                        2
                    }
                } else if vram_gb <= 6 || model % 100 == 50 {
                    1
                } else {
                    2
                };
                let arch = match rtx {
                    50 => "Blackwell (RTX 50)",
                    40 => "Ada Lovelace (RTX 40)",
                    30 => "Ampere (RTX 30)",
                    20 => "Turing (RTX 20)",
                    _ => "GeForce RTX",
                }
                .to_owned();
                GpuClassification {
                    gpu_vendor: "nvidia",
                    gpu_arch: arch,
                    gpu_tier: tier,
                    amd_rdna_gen: None,
                    intel_arc_gen: None,
                    supports_dxr: true,
                    supports_dlss: true,
                    supports_native_dlss_fg: rtx >= 40,
                    supports_antilag2: false,
                    supports_xell: false,
                }
            } else {
                let arch = if upper.contains("GTX 16") {
                    "Turing (GTX 16)"
                } else if upper.contains("GTX 10") {
                    "Pascal (GTX 10)"
                } else {
                    "NVIDIA Legacy / GTX"
                }
                .to_owned();
                let tier = if vram_gb >= 8 { 2 } else { 1 };
                GpuClassification {
                    gpu_vendor: "nvidia",
                    gpu_arch: arch,
                    gpu_tier: tier,
                    amd_rdna_gen: None,
                    intel_arc_gen: None,
                    supports_dxr: false,
                    supports_dlss: false,
                    supports_native_dlss_fg: false,
                    supports_antilag2: false,
                    supports_xell: false,
                }
            }
        }
        0x1002 => {
            let model = first_u32_after(&upper, "RX").unwrap_or(0);
            let tier = if vram_gb >= 16 && (model >= 7900 || model == 9070 && upper.contains("XT") || model == 6900 || model == 6950 || model == 6800 && upper.contains("XT")) {
                4
            } else if vram_gb >= 12 || (model >= 7700 && model < 9000) || matches!(model, 9070 | 6800 | 6750 | 6700) {
                3
            } else if vram_gb >= 8 && (model >= 5600 || model == 0) {
                2
            } else {
                1
            };
            let arch = match amd_rdna_gen {
                Some(4) => "RDNA 4 (RX 9000)",
                Some(3) => "RDNA 3 (RX 7000)",
                Some(2) => "RDNA 2 (RX 6000)",
                Some(1) => "RDNA 1 (RX 5000)",
                _ => "AMD Radeon",
            }
            .to_owned();
            GpuClassification {
                gpu_vendor: "amd",
                gpu_arch: arch,
                gpu_tier: tier,
                amd_rdna_gen,
                intel_arc_gen: None,
                supports_dxr: amd_rdna_gen.is_some_and(|g| g >= 2),
                supports_dlss: false,
                supports_native_dlss_fg: false,
                supports_antilag2: amd_rdna_gen.is_some(),
                supports_xell: false,
            }
        }
        0x8086 => {
            let arch = match intel_arc_gen {
                Some(2) => "Battlemage (Arc B)",
                Some(1) => "Alchemist (Arc A)",
                _ => "Intel Graphics",
            }
            .to_owned();
            let tier = if (upper.contains("B580") || upper.contains("A770")) && vram_gb >= 12 {
                3
            } else if intel_arc_gen.is_some() && vram_gb >= 8 {
                2
            } else {
                1
            };
            GpuClassification {
                gpu_vendor: "intel",
                gpu_arch: arch,
                gpu_tier: tier,
                amd_rdna_gen: None,
                intel_arc_gen,
                supports_dxr: intel_arc_gen.is_some(),
                supports_dlss: false,
                supports_native_dlss_fg: false,
                supports_antilag2: false,
                supports_xell: true,
            }
        }
        _ => GpuClassification {
            gpu_vendor: "unknown",
            gpu_arch: "Unknown GPU".to_owned(),
            gpu_tier: if vram_gb >= 12 { 3 } else if vram_gb >= 8 { 2 } else { 1 },
            amd_rdna_gen: None,
            intel_arc_gen: None,
            supports_dxr: vram_gb >= 8,
            supports_dlss: false,
            supports_native_dlss_fg: false,
            supports_antilag2: false,
            supports_xell: false,
        },
    }
}

#[derive(Default)]
struct CpuTopology {
    physical_cores: usize,
    p_cores: usize,
    e_cores: usize,
    l1_cache_kb: u32,
    l2_cache_kb: u32,
    l3_cache_kb: u32,
}

#[cfg(windows)]
fn read_cpu_topology_and_caches(logical_cores: usize) -> CpuTopology {
    use std::collections::BTreeSet;
    use windows::Win32::Foundation::ERROR_INSUFFICIENT_BUFFER;
    use windows::Win32::System::SystemInformation::{
        GetLogicalProcessorInformationEx, RelationAll, RelationCache, RelationProcessorCore,
        SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX,
    };

    let mut len = 0u32;
    // SAFETY: probing required buffer size with null pointer.
    let first = unsafe { GetLogicalProcessorInformationEx(RelationAll, None, &mut len) };
    if first.is_ok() || len == 0 {
        return CpuTopology {
            physical_cores: logical_cores,
            ..Default::default()
        };
    }
    if windows::core::Error::from_win32().code() != ERROR_INSUFFICIENT_BUFFER.to_hresult() {
        return CpuTopology {
            physical_cores: logical_cores,
            ..Default::default()
        };
    }
    let align = std::mem::align_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>();
    let count = (len as usize).div_ceil(size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>().max(align));
    let mut storage = vec![
        unsafe { std::mem::zeroed::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>() };
        count + 2
    ];
    let mut buf_bytes = (storage.len() * size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>()) as u32;
    // SAFETY: properly aligned buffer of `buf_bytes`.
    if unsafe { GetLogicalProcessorInformationEx(RelationAll, Some(storage.as_mut_ptr()), &mut buf_bytes) }.is_err() {
        return CpuTopology {
            physical_cores: logical_cores,
            ..Default::default()
        };
    }

    let base = storage.as_ptr().cast::<u8>();
    let end = buf_bytes as usize;
    let mut offset = 0usize;
    let mut core_classes = Vec::new();
    let mut seen_caches = BTreeSet::new();
    let mut l1_bytes = 0u64;
    let mut l2_bytes = 0u64;
    let mut l3_bytes = 0u64;

    while offset + 8 <= end {
        // SAFETY: `offset + 8 <= end` verified above and pointer stays inside allocated buffer.
        let rec = unsafe { &*(base.add(offset).cast::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>()) };
        let rec_size = rec.Size as usize;
        if rec_size < 8 || offset + rec_size > end {
            break;
        }
        if rec.Relationship == RelationProcessorCore {
            // SAFETY: union variant matches `RelationProcessorCore`.
            let proc_rel = unsafe { &rec.Anonymous.Processor };
            core_classes.push(proc_rel.EfficiencyClass);
        } else if rec.Relationship == RelationCache {
            // SAFETY: union variant matches `RelationCache`.
            let cache = unsafe { &rec.Anonymous.Cache };
            // SAFETY: `GroupMask` is valid when `RelationCache` is present.
            let mask = unsafe { cache.Anonymous.GroupMask };
            if seen_caches.insert((cache.Level, cache.Type.0, mask.Group, mask.Mask)) {
                let bytes = u64::from(cache.CacheSize);
                match cache.Level {
                    1 => l1_bytes += bytes,
                    2 => l2_bytes += bytes,
                    3 => l3_bytes += bytes,
                    _ => {}
                }
            }
        }
        offset += rec_size;
    }

    let physical_cores = if core_classes.is_empty() {
        logical_cores
    } else {
        core_classes.len()
    };
    let max_eff = core_classes.iter().copied().max().unwrap_or(0);
    let min_eff = core_classes.iter().copied().min().unwrap_or(0);
    let (p_cores, e_cores) = if max_eff > min_eff {
        let p = core_classes.iter().filter(|&&e| e > min_eff).count();
        let e = core_classes.len().saturating_sub(p);
        (p, e)
    } else {
        (0, 0)
    };

    CpuTopology {
        physical_cores,
        p_cores,
        e_cores,
        l1_cache_kb: (l1_bytes / 1024) as u32,
        l2_cache_kb: (l2_bytes / 1024) as u32,
        l3_cache_kb: (l3_bytes / 1024) as u32,
    }
}

#[cfg(not(windows))]
fn read_cpu_topology_and_caches(logical_cores: usize) -> CpuTopology {
    CpuTopology {
        physical_cores: logical_cores,
        ..Default::default()
    }
}

pub fn parse_rtx_gen(vendor_id: u32, gpu_name: Option<&str>) -> Option<u8> {
    if vendor_id != 0x10de {
        return None;
    }
    let name = gpu_name?.to_ascii_uppercase();
    let after = name.split("RTX").nth(1)?;
    let digits: String = after
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect();
    let num: u32 = digits.parse().ok()?;
    match num {
        5000..=5999 => Some(50),
        4000..=4999 => Some(40),
        3000..=3999 => Some(30),
        2000..=2999 => Some(20),
        _ => None,
    }
}

#[cfg(windows)]
fn nvidia_driver_str(umd: u64) -> String {
    let c = ((umd >> 16) & 0xffff) as u32;
    let d = (umd & 0xffff) as u32;
    let joined = (c % 10) * 10000 + d;
    format!("{}.{:02}", joined / 100, joined % 100)
}

#[cfg(windows)]
fn read_cpu_name() -> Option<String> {
    use windows::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
    use windows::core::HSTRING;

    let key = HSTRING::from(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
    let value = HSTRING::from("ProcessorNameString");
    let mut buf = [0u16; 256];
    let mut bytes = (buf.len() * 2) as u32;
    // SAFETY: terminated HSTRINGs and bounded buffer.
    let status = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            &key,
            &value,
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut bytes),
        )
    };
    if status.is_err() {
        return None;
    }
    let len = (bytes as usize / 2).min(buf.len());
    let text = String::from_utf16_lossy(&buf[..len])
        .trim_matches(['\0', ' '])
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (!text.is_empty()).then_some(text)
}

#[cfg(windows)]
fn read_primary_display() -> (Option<u32>, Option<u32>, Option<u32>) {
    use windows::Win32::Graphics::Gdi::{DEVMODEW, ENUM_CURRENT_SETTINGS, EnumDisplaySettingsW};
    use windows::core::PCWSTR;

    let mut dm = DEVMODEW {
        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    // SAFETY: sized DEVMODEW for the primary display adapter's current mode.
    let ok = unsafe { EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut dm) }.as_bool();
    if !ok {
        return (None, None, None);
    }
    let w = (dm.dmPelsWidth >= 640).then_some(dm.dmPelsWidth);
    let h = (dm.dmPelsHeight >= 360).then_some(dm.dmPelsHeight);
    let hz = (dm.dmDisplayFrequency >= 24 && dm.dmDisplayFrequency <= 1000)
        .then_some(dm.dmDisplayFrequency);
    (w, h, hz)
}

#[cfg(windows)]
pub fn detect() -> Hardware {
    use windows::{
        Wdk::System::SystemServices::RtlGetVersion,
        Win32::{
            Graphics::Dxgi::{
                CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE,
                DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, IDXGIAdapter1, IDXGIDevice, IDXGIFactory1,
                IDXGIFactory6,
            },
            System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX, OSVERSIONINFOW},
        },
        core::Interface,
    };

    let mut version = OSVERSIONINFOW {
        dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    // SAFETY: DXGI queries discrete hardware adapter descriptors and driver UMD version.
    let chosen = unsafe {
        CreateDXGIFactory1::<IDXGIFactory1>()
            .ok()
            .and_then(|factory| {
                let preferred = factory.cast::<IDXGIFactory6>().ok();
                (0..)
                    .map_while(|index| {
                        preferred
                            .as_ref()
                            .map_or_else(
                                || factory.EnumAdapters1(index),
                                |factory| {
                                    factory.EnumAdapterByGpuPreference::<IDXGIAdapter1>(
                                        index,
                                        DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,
                                    )
                                },
                            )
                            .ok()
                    })
                    .filter_map(|adapter| adapter.GetDesc1().ok().map(|desc| (adapter, desc)))
                    .filter(|(_, desc)| desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
                    .find(|(_, desc)| {
                        desc.DedicatedVideoMemory > 0
                            || matches!(desc.VendorId, 0x10de | 0x1002 | 0x8086)
                    })
            })
    };
    let os = if unsafe { RtlGetVersion(&mut version) }.is_ok() {
        let name = if version.dwBuildNumber >= 22000 {
            "Windows 11"
        } else {
            "Windows"
        };
        format!(
            "{name} {}.{}.{}",
            version.dwMajorVersion, version.dwMinorVersion, version.dwBuildNumber
        )
    } else {
        "Windows".into()
    };
    let mut mem = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: plain sized Win32 memory status query.
    let total_ram_bytes = unsafe { GlobalMemoryStatusEx(&mut mem) }
        .ok()
        .map(|()| mem.ullTotalPhys);

    let (gpu, vram_bytes, vendor_id, device_id, nvidia_driver) = match chosen {
        Some((adapter, desc)) => {
            let name = String::from_utf16_lossy(&desc.Description)
                .trim_end_matches('\0')
                .to_owned();
            let driver = if desc.VendorId == 0x10de {
                // SAFETY: valid DXGI adapter reference.
                unsafe { adapter.CheckInterfaceSupport(&IDXGIDevice::IID) }
                    .ok()
                    .map(|umd| nvidia_driver_str(umd as u64))
            } else {
                None
            };
            (
                Some(name),
                Some(desc.DedicatedVideoMemory),
                desc.VendorId,
                desc.DeviceId,
                driver,
            )
        }
        None => (None, None, 0, 0, None),
    };
    let gpu_class = classify_gpu(vendor_id, gpu.as_deref(), vram_bytes);
    let rtx_gen = parse_rtx_gen(vendor_id, gpu.as_deref());
    let (monitor_width, monitor_height, monitor_hz) = read_primary_display();
    let logical_cores = std::thread::available_parallelism().map_or(1, usize::from);
    let topo = read_cpu_topology_and_caches(logical_cores);
    Hardware {
        gpu,
        vram_bytes,
        vendor_id,
        device_id,
        rtx_gen,
        nvidia_driver,
        cpu_name: read_cpu_name(),
        logical_cores,
        physical_cores: topo.physical_cores,
        p_cores: topo.p_cores,
        e_cores: topo.e_cores,
        l1_cache_kb: topo.l1_cache_kb,
        l2_cache_kb: topo.l2_cache_kb,
        l3_cache_kb: topo.l3_cache_kb,
        gpu_vendor: gpu_class.gpu_vendor.to_owned(),
        gpu_arch: gpu_class.gpu_arch,
        gpu_tier: gpu_class.gpu_tier,
        amd_rdna_gen: gpu_class.amd_rdna_gen,
        intel_arc_gen: gpu_class.intel_arc_gen,
        supports_dxr: gpu_class.supports_dxr,
        supports_dlss: gpu_class.supports_dlss,
        supports_native_dlss_fg: gpu_class.supports_native_dlss_fg,
        supports_antilag2: gpu_class.supports_antilag2,
        supports_xell: gpu_class.supports_xell,
        total_ram_bytes,
        monitor_width,
        monitor_height,
        monitor_hz,
        os,
    }
}

#[cfg(windows)]
pub fn primary_display_size() -> Option<(u32, u32)> {
    let (w, h, _) = read_primary_display();
    Some((w?, h?))
}

#[cfg(not(windows))]
pub fn primary_display_size() -> Option<(u32, u32)> {
    None
}

#[cfg(not(windows))]
pub fn detect() -> Hardware {
    let logical_cores = std::thread::available_parallelism().map_or(1, usize::from);
    let gpu_class = classify_gpu(0, None, None);
    Hardware {
        gpu: None,
        vram_bytes: None,
        vendor_id: 0,
        device_id: 0,
        rtx_gen: None,
        nvidia_driver: None,
        cpu_name: None,
        logical_cores,
        physical_cores: logical_cores,
        p_cores: 0,
        e_cores: 0,
        l1_cache_kb: 0,
        l2_cache_kb: 0,
        l3_cache_kb: 0,
        gpu_vendor: gpu_class.gpu_vendor.to_owned(),
        gpu_arch: gpu_class.gpu_arch,
        gpu_tier: gpu_class.gpu_tier,
        amd_rdna_gen: None,
        intel_arc_gen: None,
        supports_dxr: false,
        supports_dlss: false,
        supports_native_dlss_fg: false,
        supports_antilag2: false,
        supports_xell: false,
        total_ram_bytes: None,
        monitor_width: None,
        monitor_height: None,
        monitor_hz: None,
        os: std::env::consts::OS.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rtx_generations_only_on_nvidia_rtx_gpus() {
        assert_eq!(parse_rtx_gen(0x10de, Some("NVIDIA GeForce RTX 5060 Ti")), Some(50));
        assert_eq!(parse_rtx_gen(0x10de, Some("NVIDIA GeForce RTX 4070 SUPER")), Some(40));
        assert_eq!(parse_rtx_gen(0x10de, Some("NVIDIA GeForce RTX 3080 Ti")), Some(30));
        assert_eq!(parse_rtx_gen(0x10de, Some("NVIDIA GeForce RTX 2060")), Some(20));
        assert_eq!(parse_rtx_gen(0x10de, Some("NVIDIA GeForce GTX 1660 Ti")), None);
        assert_eq!(parse_rtx_gen(0x1002, Some("AMD Radeon RX 7900 XTX")), None);
        assert_eq!(parse_rtx_gen(0x8086, Some("Intel(R) Arc(TM) B580 Graphics")), None);
    }

    #[test]
    fn classifies_nvidia_amd_intel_gpus_correctly() {
        let gtx = classify_gpu(0x10de, Some("NVIDIA GeForce GTX 1660 Ti"), Some(6 << 30));
        assert_eq!(gtx.gpu_vendor, "nvidia");
        assert!(!gtx.supports_dxr);
        assert!(!gtx.supports_dlss);

        let rtx3060 = classify_gpu(0x10de, Some("NVIDIA GeForce RTX 3060"), Some(12 << 30));
        assert!(rtx3060.supports_dxr && rtx3060.supports_dlss && !rtx3060.supports_native_dlss_fg);
        assert_eq!(rtx3060.gpu_tier, 2);

        let rx7800 = classify_gpu(0x1002, Some("AMD Radeon RX 7800 XT"), Some(16 << 30));
        assert_eq!(rx7800.amd_rdna_gen, Some(3));
        assert!(rx7800.supports_dxr && rx7800.supports_antilag2 && !rx7800.supports_dlss);
        assert_eq!(rx7800.gpu_tier, 3);

        let rx5700 = classify_gpu(0x1002, Some("AMD Radeon RX 5700 XT"), Some(8 << 30));
        assert_eq!(rx5700.amd_rdna_gen, Some(1));
        assert!(!rx5700.supports_dxr && rx5700.supports_antilag2);

        let b580 = classify_gpu(0x8086, Some("Intel(R) Arc(TM) B580 Graphics"), Some(12 << 30));
        assert_eq!(b580.intel_arc_gen, Some(2));
        assert!(b580.supports_dxr && b580.supports_xell);
        assert_eq!(b580.gpu_tier, 3);
    }

    #[test]
    fn detect_populates_cpu_topology_safely() {
        let hw = detect();
        assert!(hw.logical_cores >= 1);
        assert!(hw.physical_cores >= 1);
        if cfg!(windows) {
            assert!(hw.l2_cache_kb > 0);
        }
    }
}
