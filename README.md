# Nyxie

Nyxie is a standalone Windows x64 fork of `larp`, an Xbox Series compatibility layer built to run Xbox Series builds of Grand Theft Auto VI from your own copy of the game with improved frame pacing, VRAM management, multi-vendor upscaling/latency support, and native PC controls.

**This repository and its release ZIP contain no original game files, game code, assets, saves, shader caches, or proprietary SDK binaries.** You must supply your own copy of the Xbox Series title. Nyxie is independent of the title's developer and publisher and compiles replacement HLSL shaders written by hand or adapted from translation output (see [shaders/replace/README.md](shaders/replace/README.md)).

## Requirements

- **OS & CPU:** Windows 10 or Windows 11 x64 on an `x86-64-v3` CPU (AVX2).
- **GPU & Drivers:** Direct3D 12 GPU with Shader Model 6.6 and Resource Binding Tier 3 ([HLSL SM 6.6 dynamic resources](https://microsoft.github.io/DirectX-Specs/d3d/HLSL_SM_6_6_DynamicResources.html#device-capability)):
  - **NVIDIA GeForce:** GTX 10/16 series (raster + FSR/XeSS + Reflex) or RTX 20/30/40/50 (hardware DXR, DLSS 4 Super Resolution, Ray Reconstruction, Reflex / Reflex 2 Frame Warp, plus Streamline Frame Generation natively on RTX 40/50 or via MFG-Unlocker on RTX 20/30/40).
  - **AMD Radeon:** RX 5000 (RDNA 1) or newer (FSR 3.1, FSR 2x Frame Generation, XeSS DP4a, and **AMD Anti-Lag 2** DX12 pacing via `amdxc64.dll`; hardware DXR on RDNA 2 / RX 6000 and newer).
  - **Intel Arc:** Alchemist (A-series) and Battlemage (B-series) or newer (XMX XeSS, up to 4x XeSS Frame Generation, DXR, and standalone **Intel XeLL** via `libxell.dll`).
- **Required Runtimes:** Microsoft Direct3D 12 Agility SDK `1.621.0` (`D3D12\D3D12Core.dll` beside `nyxie.exe`). Optional DLSS, FidelityFX FSR, Intel XeSS, NVIDIA Streamline, MFG-Unlocker, and SDL3 files are downloaded and verified by SHA-256 through **Library -> Runtimes** or `scripts\get-runtimes.ps1`.

## Quick start

Nyxie runs as a portable folder: download `nyxie-win64.zip` and `SHA256SUMS.txt` from Releases, check the archive hash (`Get-FileHash -Algorithm SHA256 .\nyxie-win64.zip`), and extract it to a writable folder **outside** your GTA VI installation directory (for example `E:\nyxie` while your game sits in `E:\GTA`).

> **Important:** Do not extract `nyxie` inside your game directory (`E:\GTA\nyxie`). Everything Nyxie creates (`data\`, `cache\`, `logs\`, `temp\`, `launcher-config.json`) stays next to `nyxie.exe` and is checked to remain outside the game folder so GTA VI files stay untouched.

### Desktop launcher

Open `nyxie-launcher.exe` (kept in the same folder as `nyxie.exe`, requires WebView2):

1. Open **Settings -> Game & Paths** and select your game folder containing `game_scarlett_master.exe`.
2. Open **Library -> Runtimes** and verify or download any runtime packages you want to use (`D3D12`, `SDL3`, `DLSS`, `FSR`, `XeSS`, `Streamline`, `MFG-Unlocker`).
3. Open **Library -> PC Setup** to inspect pagefile size, HAGS, GPU selection, NVIDIA shader-heap limit, and optional LarpCity save import.
4. Configure graphics under **Library -> Overview** (**Quick Settings**) or **Library -> Game settings** (9 categories with per-GPU opt-in recommendations instead of forced presets).
5. Optionally warm shader PSOs ahead of play with **Prepare Shaders** (`Library -> Warm-up`), then click **Play**.

### Command line

Run `scripts\get-runtimes.ps1` in the extracted folder to download and verify required runtime components, then launch `nyxie.exe`:

```powershell
.\scripts\get-runtimes.ps1 -Components D3D12,DLSS,Streamline,MFG,FSR,XeSS,SDL3
$env:LARP_DLSS_PATH = Join-Path $PWD.Path 'bin\dlss'
$env:LARP_STREAMLINE_DIR = Join-Path $PWD.Path 'bin\streamline'
$env:LARP_MFG_UNLOCKER = Join-Path $PWD.Path 'bin\mfg\MFGUnlocker.dll'
$env:LARP_FSR_PATH = Join-Path $PWD.Path 'bin\fsr'
$env:LARP_XESS_PATH = Join-Path $PWD.Path 'bin\xess'
$env:LARP_RESOLUTION = '2560x1440'
$env:LARP_FRAME_RATE = '60'
.\nyxie.exe run 'E:\GTA\game_scarlett_master.exe' --execute --console series-s
```

Run `.\nyxie.exe config` to inspect active data and cache paths. Both default to portable `data\` and `cache\` folders or can be redirected via `LARP_DATA_DIR` and `LARP_CACHE_DIR`.

## Features

### Multi-vendor upscaling, sharpening & frame generation

- **Upscalers:** Game TAAU (`off`), NVIDIA DLSS (`dlss`, presets `A`-`M` including `K`/`M`/`L`), AMD FSR (`fsr`), and Intel XeSS (`xess`). All three custom backends (`DLSS`, `FSR`, `XeSS`) support Series S Native AA / DLAA up to `2560x1600`, seed `LARP_MIP_BIAS` (`auto` NVIDIA formula by default), and run post-upscale sharpening (`AMD RCAS`, `AMD CAS`, or `Depth-Aware RCAS`).
- **Scale modes:** `Native`, `Ultra Quality` (77%), `Quality` (67%), `Balanced` (58%), `Performance` (50%), and `Ultra Performance` (33%), aligned to 16-pixel tiles to avoid half-tile reflection artifacts.
- **Frame generation:** NVIDIA Streamline DLSS-G (`2x`-`6x`, native on RTX 40/50 or via MFG-Unlocker on RTX 20/30/40), AMD FSR FG (`2x` on any GPU), and Intel XeFG (`2x` on any GPU, up to `4x` on Intel Arc).
- **Low latency:** **NVIDIA Reflex** (Plus Boost and Reflex 2 Frame Warp when `nvngx_latewarp.dll` is present), **AMD Anti-Lag 2** DX12 (`amdxc64.dll`), and **Intel XeLL** (`libxell.dll`), automatically gated by detected GPU vendor.

- **Engine & VRAM stability:** Includes 4 ms per-frame pipeline compilation wait budgeting (`LARP_PIPELINE_WAIT_MS` / `LARP_WAIT_PIPELINES=1`), bounded Present fence waits (2 ms default or 25 ms under `LARP_STRICT_PRESENT_SYNC=1`), WDDM heap residency management & alias heap pooling (`LARP_RESIDENCY_PRIORITY`, `LARP_RESIDENCY_ALIAS_POOL`), optional RT indirect dispatch guard (`LARP_GUARD_RT_DISPATCH=1`), automatic AMD SEH shader-compiler guard (`LARP_COMPILER_GUARD`), DirectStorage decompression caching, and page-safe VEH crash telemetry.

### Multi-aspect resolutions up to 8K & built-in VI-Ultrawide

- Unified resolution dropdown from `1024x768` up to **`7680x4320` (8K)** across `16:9`, `16:10`, `21:9`, `32:9`, `4:3`, and `5:4` (`Native` resolves automatically to your primary monitor dimensions).
- Selecting any resolution outside the title's fixed `16:9` table engages built-in [VI-Ultrawide](https://github.com/outcome/VI-Ultrawide) aspect, camera, and UI-plane patches cleanly without external `dxgi.dll` injectors. Toggling **Ultrawide aspect patches** also exposes `ultrawide\uw-options.ini` (`fov_scale`, `hud_scale`, etc.).

### Native PC controls & telemetry HUD (`F9` / `F10`)

- **Native RAGE PC Input:** `Shift` (Sprint), `Space` (Jump), `Ctrl` (Crouch), and `R` (Reload) wire directly to RAGE `CControl` slots so they behave properly on both Xbox `Default` and `Classic` controller schemes, alongside raw 1:1 mouse aiming, vehicle/aircraft bindings, and live `F10 -> Controls` editing. Choosing `Xbox` or `PlayStation` prompt icons locks M&K context remapping until switched back to `Auto` or `PC Keys`.
- **Hotkeys:** `F5` force on-foot toggle, `F6` cursor lock/unlock, `F7` first-person camera, `F8` cycle vehicle camera auto-center, `[` / `]` live ADS sensitivity, `F9` telemetry HUD, `F10` in-game settings overlay, `Alt+Enter` borderless fullscreen toggle.
- **F9 Performance Panel:** First press shows the compact horizontal Simple strip (`FPS`, `FG`, frame time, input latency, average FPS); second press opens the Full card (120-frame oscilloscope, 1%/0.1%/P95/Max percentiles, CPU topology + cache + thread load, GPU render/thermal/power/clock sensors via NVML/ADL2, Pipeline Balance bar, 10-pool VRAM allocator + DXGI budget marker, and active render pipeline summary). Can start `Hidden`, `Simple Strip`, or `Full Card`.

### Hardware inspection & mods

- Reads physical/logical CPU cores, P/E core split, and `L1`/`L2`/`L3` cache capacity via Windows `GetLogicalProcessorInformationEx` plus DXGI GPU identity to show non-intrusive opt-in tuning suggestions (`Recommended: ... Apply`) without overriding your manual settings.
- Loads `.dll` and `.asi` plugins placed under `mods\` beside `nyxie.exe` (configurable via **Library -> Mods** or `LARP_MODS_DIR`, disabled via `LARP_NO_MODS=1`).

## Historical benchmarks

Measured prior to `v1.1.0` on an **RTX 3070 8 GB** + **Ryzen 5 7600 (6C/12T)** at `1920x1080`, Xbox Series S profile, **DLSS Quality (Preset K)**, **Hardware Ray Tracing ON**, **Frame Generation OFF**, 8 subrender workers, warm caches (`-NoCardTimes`):

| Benchmark (`v0.4.0` vs LarpCity `v1.2.6-rc.2`) | Nyxie `v0.4.0` | LarpCity `v1.2.6-rc.2` (`06c7b857`) | Delta |
| --- | ---: | ---: | ---: |
| City median (120 s open world) | `30.4 fps` (`33.0 ms`) | `25.4 fps` (`39.4 ms`) | `+19.7%` (`+5.0 fps`) |
| City matched draws (`8.4k-9.1k`) | `29.8 fps` | `26.0 fps` | `+14.6%` (`+3.8 fps`) |
| City 1% low (`p99` frametime) | `23.4 fps` (`42.8 ms`) | `20.4 fps` (`49.1 ms`) | `+14.7%` (`+3.0 fps`) |
| City CPU frame prep | `3.9 ms` | `6.3 ms` | `-38.1%` (`-2.4 ms`) |
| Prologue median | `47.0 fps` | `43.2 fps` | `+8.8%` (`+3.8 fps`) |
| Prologue peak VRAM | `6,122 MB` | `6,414 MB` | `-292 MB` |

<details>
<summary>Earlier prologue regression runs (v0.2.2 -> v0.3.0 Fat LTO + PGO)</summary>

| Build | Overall Median | Mean | 1% Low | CPU Prep | Peak VRAM | World Entry |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original `cnf` v2 (`ce75e9b`) | `40.20 fps` | `36.34 fps` | - | - | `7,511 MB` | `60.5 s` |
| Nyxie `v0.2.2` | `49.70 fps` | `45.59 fps` | - | - | `7,428 MB` | `52.4 s` |
| Nyxie `v0.3.0` (PGO) | `49.70 fps` | `47.11 fps` | - | - | `6,415 MB` | `42.4 s` |
| Same-path `-Fast`: `v0.2.2` -> `v0.3.0` | `38.70` -> `50.00 fps` | `39.67` -> `47.14 fps` | `25.40` -> `33.40 fps` | `6.20` -> `3.00 ms` | - | - |

</details>

See [CHANGELOG.md](CHANGELOG.md) for the full release history.

## Environment diagnostics

Restart the game after changing any environment variable:

| Variable | Effect |
| --- | --- |
| `LARP_WAIT_PIPELINES=1` | Block every draw until its D3D12 PSO finishes compiling (`0` / unset uses the 4 ms per-frame wait budget). |
| `LARP_STRICT_PRESENT_SYNC=1` | Extend the Present queue fence hold up to 25 ms (unset uses 2 ms bounded wait). |
| `LARP_GUARD_RT_DISPATCH=1` | Skip RT indirect compute dispatches when acceleration structures or mesh shaders are unavailable. |
| `LARP_COMPILER_GUARD=0` | Disable automatic AMD SEH fault guard around driver PSO creation. |
| `LARP_RESIDENCY_PRIORITY=0` | Disable WDDM heap residency priority demotion under VRAM pressure. |
| `LARP_HITCH_MS=100` | Log frames of 100 ms or longer (`0` disables hitch logs). |
| `LARP_THIN_PRIORITY=normal` | Keep default translator thread priority and power policy. |
| `LARP_BG_ECORES=0` | Disable efficiency-core pinning on hybrid CPUs. |
| `LARP_IN_WORLD_PIPELINE_WORKERS=2` | Limit in-world pipeline worker count. |
| `LARP_LAZY_PIPELINES=1` | Defer unused pipeline replay until first draw. |
| `LARP_PIPELINE_BANNER=startup` | Show pipeline progress only during startup. |
| `LARP_KEEP_GRAPHICS_PIPELINES=base` | Retain extra base pipelines in RAM (`all` includes quads). |
| `LARP_RR_PREWARM_SR=0` | Skip prewarming fallback SR while Ray Reconstruction is on. |
| `LARP_DLSS_KEEP_SR=0` | Release SR handle while Ray Reconstruction runs. |

## Build from source

Requirements:
- Rust toolchain specified in `rust-toolchain.toml` (`rustup`)
- Visual Studio Build Tools (C++ x64 workload + Windows SDK) and x64 `dxc.exe` (`DXC` env var optional)
- Node.js 24, `pnpm` 11+, and Microsoft Edge WebView2 (NSIS optional for `-WithInstaller`)

Run verification checks (requires no GTA VI files):

```powershell
.\scripts\check.ps1                   # Core runtime + launcher UI + Tauri tests
.\scripts\check.ps1 -Scope Runtime    # Core workspace tests only
.\scripts\check.ps1 -Scope Launcher   # UI build/tests + Tauri tests only
.\scripts\tests\build-release.ps1     # Packaging validation with temporary fixtures
```

Build the portable release archive (`dist\nyxie-win64`, `dist\nyxie-win64.zip`, `dist\SHA256SUMS.txt`):

```powershell
.\scripts\build-release.ps1
```

Pass `-AllowDirty` for uncommitted local tests, `-RuntimeDir <path>` to source already-downloaded `D3D12\` and `bin\` runtimes, or `-TargetDir <path>` to place Cargo output outside the repository.

## License and credits

Nyxie is licensed under **GPL-3.0-or-later**. See [LICENSE](LICENSE) and [GPLv3 section 6](https://www.gnu.org/licenses/gpl-3.0.html#section6). Complete corresponding source code, build scripts, replacement shader HLSL, and launcher sources must accompany binary distributions.

Upstream and community projects incorporated or credited:
- **VIctory** by Marvisak and contributors ([GitHub](https://github.com/Marvisak/VIctory)) and **XCL** by ivall and contributors ([GitHub](https://github.com/ivall/xcl)).
- **CNF larp** ([roystonfernz21/CNF-larp-GTA-6](https://github.com/roystonfernz21/CNF-larp-GTA-6)) and **Darner** (`v2026.12.04.01`, mouse/keyboard hooks & post-processing strips).
- **Community Enhanced larp** ([gamingwithhomie/larp](https://github.com/gamingwithhomie/larp)) and **Upstream `larpcity/larp`** ([larpcity/larp](https://github.com/larpcity/larp)).
- **Vodka** (`skuza-oss/vodka`) selective rendering, streaming, and clarity fixes integrated through `v0.7.0`.
- **VI-Ultrawide** by outcome ([outcome/VI-Ultrawide](https://github.com/outcome/VI-Ultrawide), built in as `crates/larp-ultrawide`).
- **Universal MFG-Unlocker** ([dashdogy/MFG-Unlocker](https://github.com/dashdogy/MFG-Unlocker)).
- **OceanDrive**, **GIMZZY**, **DropItLikeItsHot**, **MiniXS**, **Boxon**, and **Tequila** (`recompdev/tequila`, GPL).
- **AMD GPUOpen FidelityFX / Anti-Lag 2 SDK** (MIT ABI) and **Intel XeSS / XeLL SDK**.
