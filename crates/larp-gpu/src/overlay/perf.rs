//! The performance panel, in the output's top left corner
//! ([`super::show_in_corner`]): the title's frame rate and frame time over
//! the last second (with the rate frame generation presents at, while it
//! runs, in brackets after the title's) and a graph of the last frames'
//! times, the same pair
//! for the slowest hundredth and thousandth of the last minute's frames and
//! for its longest frame, how busy the card is and what a frame copies, how
//! busy the processors are (this process and the whole PC), the
//! process's and the card's memory (VRAM use, streaming target and DXGI
//! budget), what of the card's memory each of the layer's
//! pools holds (`crate::hostmem`), and the host pipelines made and being
//! made. Toggled with F9 (`larp_hle`'s
//! gameinput), shown from the start with `LARP_PERF_OVERLAY=1`. The
//! settings menu, in the middle, shows beside it.
//!
//! Hidden, a present reads one atomic here. Shown, each of the title's
//! frames at the host's present notes its time ([`frame`]), and four times a
//! second a worker makes and draws the panel from the recorded times, the
//! frame line's figures ([`second`]), and the system's memory queries.

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

/// The panel's size: off, simple (FPS, frame time, 1% low), or full.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Size {
    Off = 0,
    Simple = 1,
    Full = 2,
}

impl Size {
    pub fn of(n: u32) -> Size {
        match n % 3 {
            1 => Size::Simple,
            2 => Size::Full,
            _ => Size::Off,
        }
    }
}

/// Presses of F9 so far (`Size::of(TOGGLES)` cycles Off -> Simple -> Full -> Off);
/// [`UNREAD`] until the environment was read.
static TOGGLES: AtomicU32 = AtomicU32::new(UNREAD);
const UNREAD: u32 = u32::MAX;

/// Which sections appear in the expanded horizontal F9 panel (`LARP_PERF_SECTIONS`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Sections {
    pacing: bool,
    graph: bool,
    cpu: bool,
    gpu: bool,
    memory: bool,
    sources: bool,
    pipelines: bool,
}

impl Sections {
    fn all() -> Self {
        Self {
            pacing: true,
            graph: true,
            cpu: true,
            gpu: true,
            memory: true,
            sources: true,
            pipelines: true,
        }
    }

    fn parse(spec: &str) -> Self {
        let trimmed = spec.trim();
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("all") {
            return Self::all();
        }
        let mut s = Self {
            pacing: false,
            graph: false,
            cpu: false,
            gpu: false,
            memory: false,
            sources: false,
            pipelines: false,
        };
        for tok in trimmed.split([',', ';', ' ']).map(str::trim).filter(|t| !t.is_empty()) {
            match tok.to_ascii_lowercase().as_str() {
                "pacing" | "fps" => s.pacing = true,
                "graph" | "bars" => s.graph = true,
                "cpu" | "processor" => s.cpu = true,
                "gpu" | "graphics" => s.gpu = true,
                "memory" | "mem" | "vram" | "ram" => s.memory = true,
                "sources" | "runtime" | "stack" => s.sources = true,
                "pipelines" | "shaders" => s.pipelines = true,
                "all" => return Self::all(),
                _ => {}
            }
        }
        s
    }

    fn active() -> Self {
        use std::sync::OnceLock;
        static S: OnceLock<Sections> = OnceLock::new();
        *S.get_or_init(|| {
            std::env::var("LARP_PERF_SECTIONS")
                .map(|v| Self::parse(&v))
                .unwrap_or_else(|_| Self::all())
        })
    }
}

/// [`TOGGLES`], read from the environment the first time.
fn toggles() -> u32 {
    let t = TOGGLES.load(Ordering::Acquire);
    if t != UNREAD {
        return t;
    }
    let start = match std::env::var("LARP_PERF_OVERLAY").unwrap_or_default().trim().to_ascii_lowercase().as_str() {
        "" | "0" | "off" => Size::Off,
        "mini" | "small" | "simple" => Size::Simple,
        _ => Size::Full,
    };
    let _ = TOGGLES.compare_exchange(UNREAD, start as u32, Ordering::AcqRel, Ordering::Acquire);
    TOGGLES.load(Ordering::Acquire)
}

/// Cycles the performance overlay: Off -> Simple -> Full -> Off.
pub fn toggle() {
    step_to(false);
}

/// Jumps directly between Full (Advanced) and Off when an advanced hotkey is bound.
pub fn toggle_advanced() {
    step_to(true);
}

fn step_to(advanced_jump: bool) {
    toggles();
    // Under the sampler's lock, so that a panel being made as it is hidden
    // is not shown after.
    let mut held = sampler::lock();
    let cur = TOGGLES.load(Ordering::Acquire);
    let delta = if advanced_jump {
        let want = if Size::of(cur) == Size::Full { 0 } else { 2 };
        let d = (3 + want - (cur % 3)) % 3;
        if d == 0 { 3 } else { d }
    } else {
        1
    };
    let next = TOGGLES.fetch_add(delta, Ordering::AcqRel).wrapping_add(delta);
    match Size::of(next) {
        Size::Off => {
            *held = None;
            sampler::clear();
            super::hide_corner();
        }
        Size::Simple | Size::Full => {
            // Preserve collected frame history when switching Simple -> Full
            // and force an immediate redraw on the next frame.
            if let Some(s) = held.as_mut() {
                s.switch_session(next);
            }
        }
    }
}

/// Swap chain presents so far, on either path (the title's frames, and
/// frame generation's own with them).
static PRESENTS: AtomicU64 = AtomicU64::new(0);

/// A swap chain present was made.
pub(crate) fn presented() {
    PRESENTS.fetch_add(1, Ordering::Relaxed);
}

/// Frames shown by a present beyond the one it was given: those Streamline's
/// frame generation adds to it.
pub(crate) fn presented_more(n: u64) {
    PRESENTS.fetch_add(n, Ordering::Relaxed);
}

/// The frame line's figures of its last second, as f32 bits (NaN before
/// the first): the card's busy share in percent, and the megabytes of title
/// memory a frame copied.
static BUSY: AtomicU32 = AtomicU32::new(u32::MAX);
static COPIED: AtomicU32 = AtomicU32::new(u32::MAX);
static DRAWS: AtomicU32 = AtomicU32::new(u32::MAX);

/// The frame line's figures of the second just counted (`host`'s meter).
pub(crate) fn second(busy_percent: f64, copied_mb: f64, draws_per_frame: f64) {
    BUSY.store((busy_percent as f32).to_bits(), Ordering::Relaxed);
    COPIED.store((copied_mb as f32).to_bits(), Ordering::Relaxed);
    DRAWS.store((draws_per_frame as f32).to_bits(), Ordering::Relaxed);
}

/// Thread IDs and kernel + user times from a Windows x64 SystemProcessInformation snapshot.
#[cfg(any(test, all(windows, target_arch = "x86_64")))]
fn process_threads(mut buf: &[u8], me: u32) -> Vec<(u32, u64)> {
    const HEADER: usize = 0x100;
    const THREAD: usize = 0x50;
    while buf.len() >= HEADER {
        let next = u32::from_le_bytes(buf[..4].try_into().unwrap()) as usize;
        let end = if next == 0 { buf.len() } else { next };
        if !(HEADER..=buf.len()).contains(&end) {
            break;
        }
        // UniqueProcessId is at +0x50. +0x68 is the process key (#315).
        let pid = u64::from_le_bytes(buf[0x50..0x58].try_into().unwrap());
        if pid == u64::from(me) {
            let count = u32::from_le_bytes(buf[4..8].try_into().unwrap()) as usize;
            let mut out = Vec::with_capacity(count.min((end - HEADER) / THREAD));
            for thread in buf[HEADER..end].chunks_exact(THREAD).take(count) {
                let tid = u64::from_le_bytes(thread[0x30..0x38].try_into().unwrap()) as u32;
                if tid != 0 {
                    let kernel = i64::from_le_bytes(thread[..8].try_into().unwrap()).max(0) as u64;
                    let user = i64::from_le_bytes(thread[8..16].try_into().unwrap()).max(0) as u64;
                    out.push((tid, kernel + user));
                }
            }
            return out;
        }
        buf = &buf[end..];
    }
    Vec::new()
}

#[cfg(test)]
#[test]
fn thread_sample_matches_the_process_id_and_stays_within_its_record() {
    let mut buf = [0u8; 0x350];
    buf[..4].copy_from_slice(&0x100u32.to_le_bytes());
    buf[0x68..0x70].copy_from_slice(&42u64.to_le_bytes()); // Decoy process key.
    let process = &mut buf[0x100..];
    process[..4].copy_from_slice(&0x150u32.to_le_bytes());
    process[4..8].copy_from_slice(&2u32.to_le_bytes()); // Only one complete thread fits.
    process[0x50..0x58].copy_from_slice(&42u64.to_le_bytes());
    process[0x100..0x108].copy_from_slice(&7i64.to_le_bytes());
    process[0x108..0x110].copy_from_slice(&11i64.to_le_bytes());
    process[0x130..0x138].copy_from_slice(&17u64.to_le_bytes());
    process[0x180..0x188].copy_from_slice(&99u64.to_le_bytes()); // In the next process.
    assert_eq!(process_threads(&buf, 42), [(17, 18)]);
    assert!(process_threads(&buf, 43).is_empty());
}

type CpuPercentages = (f32, f32, Option<f32>);

/// CPU use over the last second or more: this process's and the whole PC's,
/// in percent of all the PC's logical processors, and the busiest thread of
/// this process, in percent of one processor (near 100% that thread is what
/// holds the frame rate back). `None` until two readings a second apart.
/// The thread percentage needs at least one thread common to both readings.
fn cpu_percent() -> Option<CpuPercentages> {
    use std::sync::Mutex;
    use std::time::Instant;

    /// One reading: when, this process's kernel + user time, and the PC's
    /// idle and kernel + user time (all in 100 ns units).
    #[derive(Clone, Copy)]
    struct Reading {
        at: Instant,
        process: u64,
        idle: u64,
        total: u64,
    }
    /// The last reading, the figures of the last full second, and each
    /// thread's kernel + user time at the last reading.
    static LAST: Mutex<(Option<Reading>, Option<CpuPercentages>, Vec<(u32, u64)>)> = Mutex::new((None, None, Vec::new()));

    /// Each thread of this process: its id and kernel + user time (100 ns units).
    /// Uses `NtQuerySystemInformation(SystemProcessInformation)` directly instead
    /// of `CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD)` so it avoids mapping and
    /// unmapping a kernel section (`ZwUnmapViewOfSection`) and ~100 OpenThread
    /// syscalls every second while the F9 overlay is open.
    #[cfg(all(windows, target_arch = "x86_64"))]
    fn threads() -> Vec<(u32, u64)> {
        use std::ffi::c_void;
        use windows_sys::Win32::System::Threading::GetCurrentProcessId;

        #[link(name = "ntdll", kind = "raw-dylib")]
        unsafe extern "system" {
            fn NtQuerySystemInformation(
                class: u32,
                info: *mut c_void,
                len: u32,
                ret_len: *mut u32,
            ) -> i32;
        }

        const SYSTEM_PROCESS_INFORMATION: u32 = 5;
        const STATUS_INFO_LENGTH_MISMATCH: i32 = -1073741820; // 0xC0000004
        static BUF: Mutex<Vec<u8>> = Mutex::new(Vec::new());
        let mut buf = BUF.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if buf.len() < 256 * 1024 {
            buf.resize(256 * 1024, 0);
        }
        let mut ret_len = 0u32;
        for _ in 0..4 {
            // SAFETY: querying SystemProcessInformation into a reusable buffer.
            let st = unsafe {
                NtQuerySystemInformation(
                    SYSTEM_PROCESS_INFORMATION,
                    buf.as_mut_ptr().cast(),
                    buf.len() as u32,
                    &mut ret_len,
                )
            };
            if st >= 0 {
                // SAFETY: plain process ID query.
                let me = unsafe { GetCurrentProcessId() };
                return process_threads(&buf[..ret_len as usize], me);
            }
            if st == STATUS_INFO_LENGTH_MISMATCH {
                let next_len = (ret_len as usize).max(buf.len() * 2).min(32 * 1024 * 1024);
                buf.resize(next_len, 0);
            } else {
                break;
            }
        }
        Vec::new()
    }
    #[cfg(not(all(windows, target_arch = "x86_64")))]
    fn threads() -> Vec<(u32, u64)> {
        Vec::new()
    }

    #[cfg(windows)]
    fn read() -> Option<Reading> {
        use windows_sys::Win32::Foundation::FILETIME;
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes, GetSystemTimes};
        let ticks = |f: FILETIME| (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime);
        let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
        let (mut idle, mut sys_kernel, mut sys_user) = (zero, zero, zero);
        // SAFETY: plain queries filling the FILETIMEs given.
        let ok = unsafe {
            GetProcessTimes(GetCurrentProcess(), &mut created, &mut exited, &mut kernel, &mut user) != 0
                && GetSystemTimes(&mut idle, &mut sys_kernel, &mut sys_user) != 0
        };
        // The PC's kernel time includes its idle time.
        ok.then(|| Reading {
            at: Instant::now(),
            process: ticks(kernel) + ticks(user),
            idle: ticks(idle),
            total: ticks(sys_kernel) + ticks(sys_user),
        })
    }
    #[cfg(not(windows))]
    fn read() -> Option<Reading> {
        None
    }

    let mut last = LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let now = read()?;
    match last.0 {
        Some(before) if now.at.duration_since(before.at).as_secs_f32() >= 1.0 => {
            let total = now.total.saturating_sub(before.total);
            let wall = now.at.duration_since(before.at).as_secs_f64() * 1e7;
            let threads = threads();
            if total > 0 {
                let busy = total.saturating_sub(now.idle.saturating_sub(before.idle));
                let process = now.process.saturating_sub(before.process);
                let pct = |part: u64| (part as f64 * 100.0 / total as f64).clamp(0.0, 100.0) as f32;
                let busiest = threads
                    .iter()
                    .filter_map(|&(id, t)| last.2.iter().find(|p| p.0 == id).map(|p| t.saturating_sub(p.1)))
                    .max();
                let one_core = busiest.map(|t| (t as f64 * 100.0 / wall).clamp(0.0, 100.0) as f32);
                last.1 = Some((pct(process), pct(busy), one_core));
            }
            last.0 = Some(now);
            last.2 = threads;
        }
        Some(_) => {}
        None => {
            last.0 = Some(now);
            last.2 = threads();
        }
    }
    last.1
}

pub(crate) use sampler::frame;
pub(super) use sampler::{drawn, off_present};

/// Frame times (ms) for the 1% low, 0.1% low, and longest frame. Uses
/// `select_nth_unstable_by` for the mean duration of the slowest fraction.
pub(super) fn frame_lows(times: impl ExactSizeIterator<Item = f32>) -> Option<[f32; 3]> {
    let count = times.len();
    if count < 100 {
        return None;
    }
    let mut samples: Vec<_> = times.collect();
    let one = count.div_ceil(100);
    let tenth = count.div_ceil(1000);
    let descending = |a: &f32, b: &f32| b.total_cmp(a);
    samples.select_nth_unstable_by(one - 1, descending);
    let tail = &mut samples[..one];
    tail.sort_unstable_by(descending);
    Some([
        tail.iter().sum::<f32>() / one as f32,
        tail[..tenth].iter().sum::<f32>() / tenth as f32,
        tail[0],
    ])
}

/// Computes P95 frame time (ms) and frame-time jitter (population stddev, ms).
pub(super) fn frame_p95_and_jitter<'a, I>(times: I) -> Option<(f32, f32)>
where
    I: IntoIterator<Item = f32>,
{
    let mut samples: Vec<f32> = times.into_iter().collect();
    if samples.len() < 4 {
        return None;
    }
    let n = samples.len();
    let mean = samples.iter().sum::<f32>() / n as f32;
    let var = samples.iter().map(|&x| (x - mean) * (x - mean)).sum::<f32>() / n as f32;
    samples.sort_by(f32::total_cmp);
    let idx = ((n as f32 * 0.95).ceil() as usize).saturating_sub(1).min(n - 1);
    Some((samples[idx], var.sqrt()))
}

#[cfg(test)]
#[test]
fn frame_lows_match_the_sorted_tail_across_cutoffs_and_ties() {
    for n in [0usize, 99, 100, 101, 200, 999, 1000, 1001, 3600] {
        let mut times: Vec<_> = (0..n).map(|i| (i * 37 % 53 + 5) as f32).collect();
        let got = frame_lows(times.iter().copied());
        if n < 100 {
            assert_eq!(got, None);
            continue;
        }
        times.sort_by(|a, b| b.total_cmp(a));
        let mean = |k: usize| times[..k].iter().sum::<f32>() / k as f32;
        assert_eq!(got, Some([mean(n.div_ceil(100)), mean(n.div_ceil(1000)), times[0]]));
    }
}

mod sampler {
    use std::collections::VecDeque;
    use std::sync::{Condvar, Mutex, MutexGuard, OnceLock};
    use std::time::{Duration, Instant};

    use super::super::{Band, CornerOutput, Panel, Place as OverlayPlace, Prepared, Row, Span, Tone, mark_shown, prepare_deck_corner};
    use super::super::perf_deck::{
        DeckData, POOL_BIND, POOL_FED, POOL_FG, POOL_FREE, POOL_GEOM, POOL_NOPOOL, POOL_RT,
        POOL_STREAMED, POOL_TEXOBJ, POOL_TITLECOPY, VramPoolEntry,
    };
    use crate::hostmem::{Place, Pool};
    use super::{BUSY, COPIED, DRAWS, Ordering, PRESENTS, Size, TOGGLES, toggles};

    /// The compact horizontal bar width (Simple) and multi-column width (Full).
    const SIMPLE_COLUMNS: u16 = 86;
    const COLUMNS: u16 = 114;
    const GRAPH: usize = COLUMNS as usize * 4;
    /// How often the panel is made anew.
    const REFRESH: Duration = Duration::from_millis(250);
    /// The frames the rate and the time are of: the last second's.
    const RATE_OVER_MS: f32 = 1000.0;
    /// The frames the lows and the longest frame are of: the last minute's.
    const LOWS_OVER_MS: f32 = 60_000.0;
    /// The samples of the presents' count the presented rate is over (the
    /// last second's, at [`REFRESH`]).
    const PRESENT_SAMPLES: usize = 5;

    /// What the panel is made from, kept while it shows.
    pub(super) struct Sampler {
        /// The [`TOGGLES`] it was started at: shown again, it starts anew.
        toggles: u32,
        last: Instant,
        /// The last frames' times, milliseconds, oldest first.
        times: VecDeque<f32>,
        /// The times of the last [`LOWS_OVER_MS`] of frames, oldest first,
        /// and their sum.
        minute: VecDeque<f32>,
        minute_ms: f32,
        refreshed: Option<Instant>,
        /// The presents' count at the last refreshes (1s and 60s windows), oldest first.
        presents: VecDeque<(Instant, u64)>,
        minute_presents: VecDeque<(Instant, u64)>,
    }

    impl Sampler {
        fn new(toggles: u32, now: Instant) -> Self {
            Self {
                toggles,
                last: now,
                times: VecDeque::with_capacity(GRAPH + 1),
                minute: VecDeque::new(),
                minute_ms: 0.0,
                refreshed: None,
                presents: VecDeque::with_capacity(PRESENT_SAMPLES + 1),
                minute_presents: VecDeque::with_capacity(256),
            }
        }

        pub(super) fn switch_session(&mut self, toggles: u32) {
            self.toggles = toggles;
            // Force refresh on the very next present without discarding samples.
            self.refreshed = Some(self.last.checked_sub(REFRESH).unwrap_or(self.last));
        }

        /// Copies into previously used buffers when the worker has returned them.
        fn copy_from(&mut self, from: &Self) {
            self.toggles = from.toggles;
            self.last = from.last;
            self.minute_ms = from.minute_ms;
            self.refreshed = from.refreshed;
            self.times.clone_from(&from.times);
            self.minute.clone_from(&from.minute);
            self.presents.clone_from(&from.presents);
            self.minute_presents.clone_from(&from.minute_presents);
        }
    }

    static SAMPLER: Mutex<Option<Sampler>> = Mutex::new(None);

    pub(super) fn lock() -> MutexGuard<'static, Option<Sampler>> {
        SAMPLER.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The latest work and last prepared upload for the current show of F9.
    /// Rasterization, memory queries, and D3D12 allocation all run outside
    /// this lock.
    #[derive(Default)]
    struct Work {
        session: u32,
        output: Option<CornerOutput>,
        pending: Option<Sampler>,
        spare: Option<Sampler>,
        drawn: Option<Prepared>,
        changed: bool,
    }

    static WORK: Mutex<Work> = Mutex::new(Work {
        session: 0,
        output: None,
        pending: None,
        spare: None,
        drawn: None,
        changed: false,
    });
    static WAKE: Condvar = Condvar::new();
    static WORKER: OnceLock<bool> = OnceLock::new();

    pub(in crate::overlay) fn off_present() -> bool {
        WORKER.get().copied().unwrap_or(false)
    }

    fn start_worker() -> bool {
        *WORKER.get_or_init(|| {
            match std::thread::Builder::new().name("larp-perf-overlay".into()).spawn(draw_panels) {
                Ok(_) => true,
                Err(error) => {
                    tracing::warn!(%error, "performance overlay: falling back to drawing on present");
                    false
                }
            }
        })
    }

    pub(in crate::overlay) fn drawn(output: CornerOutput) -> Option<Prepared> {
        let mut work = WORK.lock().unwrap_or_else(|e| e.into_inner());
        if Size::of(work.session) == Size::Off {
            return None;
        }
        if work.output == Some(output) {
            return work.drawn.clone();
        }
        work.output = Some(output);
        let previous = work.drawn.take();
        work.changed = true;
        WAKE.notify_one();
        drop(work);
        drop(previous);
        None
    }

    pub(super) fn clear() {
        let previous = {
            let mut work = WORK.lock().unwrap_or_else(|e| e.into_inner());
            std::mem::take(&mut *work)
        };
        drop(previous);
    }

    fn stage(sampler: &Sampler) {
        let mut work = WORK.lock().unwrap_or_else(|e| e.into_inner());
        let new_session = work.session != sampler.toggles;
        work.session = sampler.toggles;
        let mut figures = work.pending.take().or_else(|| work.spare.take())
            .unwrap_or_else(|| Sampler::new(sampler.toggles, sampler.last));
        figures.copy_from(sampler);
        work.pending = Some(figures);
        work.changed = true;
        WAKE.notify_one();
        drop(work);
        if new_session {
            mark_shown(OverlayPlace::Corner);
        }
    }

    fn draw_panels() {
        let mut deck = None;
        loop {
            let (session, output, figures) = {
                let work = WORK.lock().unwrap_or_else(|e| e.into_inner());
                let mut work = WAKE.wait_while(work, |work| !work.changed).unwrap_or_else(|e| e.into_inner());
                work.changed = false;
                (work.session, work.output, work.pending.take())
            };
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                if let Some(figures) = &figures {
                    deck = Some((session, figures.deck()));
                }
                let (made_for, deck) = deck.as_ref()?;
                if *made_for != session {
                    return None;
                }
                prepare_deck_corner(deck, output?)
            }));
            let ready = result.unwrap_or_else(|_| {
                tracing::warn!("performance overlay: drawing panicked");
                None
            });
            let previous = {
                let mut work = WORK.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(figures) = figures
                    && work.spare.is_none()
                {
                    work.spare = Some(figures);
                }
                match ready {
                    Some(ready) if work.session == session && work.output == output => work.drawn.replace(ready),
                    other => other,
                }
            };
            drop(previous);
        }
    }

    /// One of the title's frames reached the host's present (on either
    /// path).
    pub(crate) fn frame() {
        if Size::of(toggles()) == Size::Off {
            return;
        }
        let mut held = lock();
        let t = TOGGLES.load(Ordering::Acquire);
        if Size::of(t) == Size::Off {
            return;
        }
        let now = Instant::now();
        if held.as_ref().is_none_or(|s| s.toggles != t) {
            *held = Some(Sampler::new(t, now));
        }
        let s = held.as_mut().expect("made above");
        if s.refreshed.is_some() {
            let ms = now.duration_since(s.last).as_secs_f32() * 1000.0;
            s.times.push_back(ms);
            if s.times.len() > GRAPH {
                s.times.pop_front();
            }
            s.minute.push_back(ms);
            s.minute_ms += ms;
            while s.minute.len() > 1 && s.minute_ms - s.minute[0] >= LOWS_OVER_MS {
                s.minute_ms -= s.minute.pop_front().unwrap_or(0.0);
            }
        }
        s.last = now;
        if s.refreshed.is_some_and(|at| now.duration_since(at) < REFRESH) {
            return;
        }
        s.refreshed = Some(now);
        let present_total = PRESENTS.load(Ordering::Relaxed);
        s.presents.push_back((now, present_total));
        if s.presents.len() > PRESENT_SAMPLES {
            s.presents.pop_front();
        }
        s.minute_presents.push_back((now, present_total));
        let minute_window = Duration::from_secs_f32(LOWS_OVER_MS / 1000.0);
        while s.minute_presents.len() > 2 && now.duration_since(s.minute_presents[1].0) >= minute_window {
            s.minute_presents.pop_front();
        }
        if start_worker() {
            stage(s);
        } else {
            super::super::show_in_corner(s.panel());
        }
    }

    fn span(column: u16, text: impl Into<String>, tone: Tone) -> Span {
        Span {
            column,
            text: text.into(),
            tone,
        }
    }

    /// Clips `s` to `max` characters, appending `~` cleanly on char boundaries.
    fn clip(s: &str, max: usize) -> String {
        let count = s.chars().count();
        if count <= max {
            s.to_owned()
        } else if max <= 1 {
            s.chars().take(max).collect()
        } else {
            let mut out: String = s.chars().take(max - 1).collect();
            out.push('~');
            out
        }
    }

    #[derive(Clone)]
    struct Cell {
        label: String,
        value: String,
        tone: Tone,
        header: bool,
    }

    impl Cell {
        fn header(text: impl Into<String>) -> Self {
            Self { label: text.into(), value: String::new(), tone: Tone::Heading, header: true }
        }
        fn row(label: impl Into<String>, value: impl Into<String>, tone: Tone) -> Self {
            Self { label: label.into(), value: value.into(), tone, header: false }
        }
        fn blank() -> Self {
            Self { label: String::new(), value: String::new(), tone: Tone::Dim, header: false }
        }
    }

    /// Lays out up to 3 columns horizontally on `[x0..x0+col_w]`, separated by `|`.
    fn push_columns(rows: &mut Vec<Row>, cols: [&[Cell]; 3], col_w: u16) {
        let starts = [0u16, col_w + 3, (col_w + 3) * 2];
        let depth = cols.iter().map(|c| c.len()).max().unwrap_or(0);
        for r in 0..depth {
            let mut spans = Vec::new();
            for ci in 0..3 {
                let x0 = starts[ci];
                if ci > 0 {
                    spans.push(span(x0 - 2, "|", Tone::Dim));
                }
                let Some(cell) = cols[ci].get(r) else { continue };
                if cell.header && !cell.label.is_empty() {
                    spans.push(span(x0, clip(&cell.label, col_w as usize), Tone::Heading));
                    continue;
                }
                if cell.label.is_empty() && cell.value.is_empty() {
                    continue;
                }
                let lw = cell.label.chars().count();
                let vw = cell.value.chars().count();
                if vw == 0 {
                    spans.push(span(x0, clip(&cell.label, col_w as usize), Tone::Dim));
                    continue;
                }
                let w = col_w as usize;
                if lw + 1 + vw <= w {
                    spans.push(span(x0, cell.label.clone(), Tone::Dim));
                    spans.push(span(x0 + (w - vw) as u16, cell.value.clone(), cell.tone));
                } else {
                    let lbl_max = w.saturating_sub(vw + 1);
                    if lbl_max >= 3 {
                        spans.push(span(x0, clip(&cell.label, lbl_max), Tone::Dim));
                        spans.push(span(x0 + (w - vw) as u16, cell.value.clone(), cell.tone));
                    } else {
                        let clipped_val = clip(&cell.value, w);
                        let cvw = clipped_val.chars().count();
                        spans.push(span(x0 + (w - cvw) as u16, clipped_val, cell.tone));
                    }
                }
            }
            rows.push(Row { band: Band::Plain, spans });
        }
    }

    fn vram_compact(used: u64, target: Option<u64>, budget: u64) -> (String, Tone) {
        let tone = if used > budget { Tone::Fixed } else { Tone::Value };
        let u = gb(used);
        let b = gb(budget);
        let text = match target.map(gb) {
            Some(t) => format!("{u:.1} / {t:.1}t / {b:.1} GB"),
            None => format!("{u:.1} / {b:.1} GB"),
        };
        (text, tone)
    }

    /// A span that ends at the panel's right edge.
    #[cfg(test)]
    fn right(text: impl Into<String>, tone: Tone) -> Span {
        let text = text.into();
        span(30u16.saturating_sub(text.chars().count() as u16), text, tone)
    }

    /// A row of a label at the left and its value at the right.
    #[cfg(test)]
    fn line(label: &str, value: impl Into<String>, tone: Tone) -> Row {
        Row {
            band: Band::Plain,
            spans: vec![span(0, label, Tone::Dim), right(value, tone)],
        }
    }

    #[cfg(test)]
    fn vram_rows(used: u64, target: Option<u64>, budget: u64) -> [Row; 2] {
        let tone = if used > budget { Tone::Fixed } else { Tone::Value };
        let used = gb(used);
        let usage = match target.map(gb) {
            Some(target) => {
                // Keep both figures within four columns, even on cards over 99 GB.
                let precision = usize::from(used.max(target) < 99.95);
                format!("used {used:.precision$}  target {target:.precision$} GB")
            }
            None => format!("used {used:.1} GB"),
        };
        [line("VRAM", usage, tone), line("DXGI budget", format!("{:.1} GB", gb(budget)), Tone::Value)]
    }

    fn gb(bytes: u64) -> f64 {
        bytes as f64 / f64::from(1u32 << 30)
    }

    /// A size as the pools' rows give it: GB with a decimal from 1 GB on,
    /// else MB.
    fn size(bytes: u64) -> String {
        if bytes >= 1 << 30 { format!("{:.1} GB", gb(bytes)) } else { format!("{} MB", bytes >> 20) }
    }

    /// A pool's colour, harmonized with the VODKA launcher theme palette.
    fn colour(pool: Pool) -> [u8; 3] {
        match pool {
            Pool::Streamed => [0xf9, 0x73, 0x16],   // Ember orange
            Pool::Textures => [0xfb, 0xbf, 0x24],   // Warm amber
            Pool::Copies => [0x4a, 0xde, 0x80],     // Ready green
            Pool::FedHeap => [0x38, 0xbd, 0xf8],    // Crisp sky
            Pool::Geometry => [0xc0, 0x84, 0xfc],   // Soft violet
            Pool::RayTracing => [0xf8, 0x71, 0x71], // Coral red
            Pool::Bind => [0x2d, 0xd4, 0xbf],       // Teal
            Pool::FrameGen => [0xf4, 0x72, 0xb6],   // Rose
            Pool::Sharpen => [0x86, 0xef, 0xac],    // Mint
            Pool::RayReconstruction => [0x81, 0x8c, 0xf8], // Periwinkle
            Pool::Upload => [0xa3, 0xe6, 0x35],     // Lime
            Pool::ReadBack => [0xd6, 0xb2, 0x8a],   // Sand
            Pool::Diagnostics => [0xa8, 0x9f, 0x96],// Warm stone
            Pool::AliasPool => [0xfd, 0xe0, 0x47],  // Bright gold
        }
    }

    /// A pool with less than this on the card has no row of its own.
    const ROW_LEAST: u64 = 64 << 20;

    /// The card's memory by the layer's pools, under the `VRAM` row: a bar
    /// of the pools and the free space of the layer's heaps stacked,
    /// largest first, and the memory no pool names after them, on a scale
    /// whose whole width is the larger of `budget` and `used` (or of what
    /// the pools hold), with a mark at the budget; then, largest first, a
    /// row for each of these of [`ROW_LEAST`] or more, its name in its
    /// colour and its size, with a bar of its share of the same scale
    /// under it; the smaller ones, whatever they are, in one row.
    fn memory_horizontal(rows: &mut Vec<Row>, budget: u64, used: u64) {
        let free = super::super::free_rgb();
        let other = super::super::other_rgb();
        let unnamed_c = super::super::unnamed_rgb();
        let a = crate::hostmem::now();
        let mut parts: Vec<(&str, u64, [u8; 3])> =
            a.largest(Place::Card).into_iter().map(|(p, bytes)| (p.name(), bytes, colour(p))).collect();
        if a.free[Place::Card as usize] > 0 {
            parts.push(("heaps free", a.free[Place::Card as usize], free));
        }
        parts.sort_by_key(|&(_, bytes, _)| std::cmp::Reverse(bytes));
        let named = a.total(Place::Card);
        let unnamed = used.saturating_sub(named);
        let scale = budget.max(used).max(named).max(1);
        let share = |bytes: u64| (u128::from(bytes) * u128::from(u16::MAX) / u128::from(scale)) as u16;
        let stacked = parts
            .iter()
            .map(|&(_, bytes, c)| (share(bytes), c))
            .chain([(share(unnamed), unnamed_c)])
            .collect();
        rows.push(Row {
            band: Band::Meter { parts: stacked, mark: Some(share(budget)), thick: 4 },
            spans: Vec::new(),
        });
        if unnamed > 0 {
            let at = parts.iter().position(|p| p.1 < unnamed).unwrap_or(parts.len());
            parts.insert(at, ("unnamed allocs", unnamed, unnamed_c));
        }
        let small: u64 = parts.iter().filter(|p| p.1 < ROW_LEAST).map(|p| p.1).sum();
        parts.retain(|p| p.1 >= ROW_LEAST);
        if small > 0 {
            parts.push(("other pools", small, other));
        }
        const COL_W: u16 = 36;
        let starts = [0u16, COL_W + 3, (COL_W + 3) * 2];
        for chunk in parts.chunks(3) {
            let mut spans = Vec::new();
            for (ci, &(name, bytes, c)) in chunk.iter().enumerate() {
                let x0 = starts[ci];
                if ci > 0 {
                    spans.push(span(x0 - 2, "|", Tone::Dim));
                }
                let tone = if c == unnamed_c { Tone::Dim } else { Tone::Rgb(c) };
                let s = size(bytes);
                let sw = s.chars().count();
                spans.push(span(x0, clip(name, (COL_W as usize).saturating_sub(sw + 1)), tone));
                spans.push(span(x0 + COL_W.saturating_sub(sw as u16), s, Tone::Text));
            }
            rows.push(Row { band: Band::Plain, spans });
        }
    }

    impl Sampler {
        fn deck(&self) -> DeckData {
            let each = crate::dlssfg::generated_each();
            let xess = crate::xefg::status().map(|(_, shown_each)| shown_each);
            let fg_active = each > 0 || xess.is_some();
            let shown = match (self.presents.front(), self.presents.back()) {
                (Some(&(t0, c0)), Some(&(t1, c1))) if fg_active && t1 > t0 => {
                    Some((c1.saturating_sub(c0)) as f64 / t1.duration_since(t0).as_secs_f64())
                }
                _ => None,
            };
            let (mut n, mut sum) = (0u32, 0.0f32);
            for &ms in self.times.iter().rev() {
                if sum >= RATE_OVER_MS {
                    break;
                }
                (n, sum) = (n + 1, sum + ms);
            }
            let frame_ms_now = if n > 0 && sum > 0.0 { Some(sum / n as f32) } else { None };
            let base_fps_f = frame_ms_now.map(|m| 1000.0 / m.max(0.001));
            let base_fps = base_fps_f.map(|v| v.round() as u32);
            let fg_fps = shown.map(|v| v.round() as u32);

            let avg_ms = if !self.minute.is_empty() && self.minute_ms > 0.0 {
                Some(self.minute_ms / self.minute.len() as f32)
            } else {
                frame_ms_now
            };
            let avg_fps = avg_ms.map(|m| (1000.0 / m.max(0.001)).round() as u32);
            let avg_fg_fps = match (self.minute_presents.front(), self.minute_presents.back()) {
                (Some(&(t0, c0)), Some(&(t1, c1))) if fg_active && t1 > t0 => {
                    let rate = (c1.saturating_sub(c0)) as f64 / t1.duration_since(t0).as_secs_f64();
                    Some(rate.round() as u32)
                }
                _ => None,
            };

            let fw_stats = crate::framewarp::overlay_stats();
            let reflex_summary = crate::reflex::overlay_summary();
            let latency_simple = if let Some(fw) = fw_stats && fw.trusted && fw.backend != 0 {
                format!("{:.1}ms", fw.age_ms)
            } else if !reflex_summary.is_empty() && reflex_summary != "n/a" {
                reflex_summary.to_owned()
            } else {
                "n/a".into()
            };

            let lows = super::frame_lows(self.minute.iter().copied());
            let p95_jit = super::frame_p95_and_jitter(self.minute.iter().copied());
            let to_fps = |ms: f32| (1000.0 / ms.max(0.001)).round() as u32;

            let sensors = super::super::super::sys_telemetry::snapshot();
            let adapter = super::super::super::sys_telemetry::adapter_meta();
            let [busy, copied, draws] = [&BUSY, &COPIED, &DRAWS].map(|v| f32::from_bits(v.load(Ordering::Relaxed)));
            let cpu_sample = super::cpu_percent();

            let gpu_load_pct = if !busy.is_nan() {
                Some(busy.round().clamp(0.0, 100.0) as u32)
            } else {
                sensors.gpu_util_pct
            };
            let gpu_render_ms = frame_ms_now.zip(gpu_load_pct).map(|(ms, p)| ms * (p as f32 / 100.0));
            let cpu_thread_ms = frame_ms_now
                .zip(cpu_sample.and_then(|(_, _, b)| b))
                .map(|(ms, b)| ms * (b / 100.0));

            let (gpu_busy_frac, cpu_lead_frac, wait_frac, timing_note) = match (gpu_render_ms, cpu_thread_ms, frame_ms_now) {
                (Some(gm), Some(cm), Some(fm)) if fm > 0.05 => {
                    let g_frac = (gm / fm).clamp(0.05, 0.90);
                    let c_frac = ((cm * 0.35) / fm).clamp(0.04, 1.0 - g_frac);
                    let w_frac = (1.0 - g_frac - c_frac).max(0.0);
                    let note = if gm >= cm { "GPU Bound".into() } else { "CPU Bound".into() };
                    (g_frac, c_frac, w_frac, note)
                }
                _ => (0.0, 0.0, 0.0, "Sampling".into()),
            };

            let vmem = crate::host::host().and_then(|h| h.video_memory_groups());
            let (vram_budget, vram_used, shared_budget, shared_used) = match vmem {
                Some(g) => (g[0][0], g[0][1], g[1][0], g[1][1]),
                None => (0, 0, 0, 0),
            };
            let vram_total = adapter
                .map(|m| m.dedicated_vram)
                .filter(|&v| v >= vram_budget && v > 0)
                .unwrap_or_else(|| vram_budget.max(vram_used));

            let a = crate::hostmem::now();
            let p_card = |p: Pool| a.pools[p as usize][Place::Card as usize];
            let named = a.total(Place::Card);
            let free_heaps = a.free[Place::Card as usize];
            let no_pool = vram_used.saturating_sub(named);
            let fg_extra = p_card(Pool::FrameGen)
                + p_card(Pool::Sharpen)
                + p_card(Pool::RayReconstruction)
                + p_card(Pool::Upload)
                + p_card(Pool::ReadBack)
                + p_card(Pool::Diagnostics)
                + p_card(Pool::AliasPool);
            let pools = vec![
                VramPoolEntry { name: "streamed textures", bytes: p_card(Pool::Streamed), color: POOL_STREAMED },
                VramPoolEntry { name: "texture objects", bytes: p_card(Pool::Textures), color: POOL_TEXOBJ },
                VramPoolEntry { name: "named by no pool", bytes: no_pool, color: POOL_NOPOOL },
                VramPoolEntry { name: "heaps' free space", bytes: free_heaps, color: POOL_FREE },
                VramPoolEntry { name: "title memory copies", bytes: p_card(Pool::Copies), color: POOL_TITLECOPY },
                VramPoolEntry { name: "geometry pieces", bytes: p_card(Pool::Geometry), color: POOL_GEOM },
                VramPoolEntry { name: "fed graphics heap", bytes: p_card(Pool::FedHeap), color: POOL_FED },
                VramPoolEntry { name: "ray tracing", bytes: p_card(Pool::RayTracing), color: POOL_RT },
                VramPoolEntry { name: "bind scratch, tables", bytes: p_card(Pool::Bind), color: POOL_BIND },
                VramPoolEntry { name: "frame generation", bytes: fg_extra, color: POOL_FG },
            ];

            let pipe_res = match crate::dlss::dispatch_sizes() {
                Some([rw, rh, ow, oh]) => format!("{rw}x{rh} -> {ow}x{oh}"),
                _ => "Native".into(),
            };
            let rt_s = if crate::rt::is_off() {
                "Off (Raster)".into()
            } else {
                let tier = adapter.map_or("DXR 1.1", |m| m.rt_tier);
                format!("{tier} {}", crate::rr::overlay_summary())
            };
            let console_profile = if crate::console::current().name().eq_ignore_ascii_case("Series X") {
                "SERIES X"
            } else {
                "SERIES S"
            };
            let gpu_model = adapter
                .map(|m| m.name.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "GPU Adapter".into());
            let cpu_model = if sensors.cpu_name.is_empty() {
                format!("CPU {}T", sensors.logical_cores)
            } else {
                sensors.cpu_name.clone()
            };

            DeckData {
                simple_mode: Size::of(self.toggles) == Size::Simple,
                console_profile,
                base_fps,
                fg_fps,
                frame_ms: frame_ms_now,
                avg_fps,
                avg_fg_fps,
                latency_simple: latency_simple.clone(),
                one_low_fps: lows.map(|[one, _, _]| to_fps(one)),
                tenth_low_fps: lows.map(|[_, tenth, _]| to_fps(tenth)),
                p95_fps: p95_jit.map(|(p95, _)| to_fps(p95)),
                longest_fps: lows.map(|[_, _, max_ms]| to_fps(max_ms)),
                jitter_ms: p95_jit.map(|(_, j)| j),
                frame_times: self.times.iter().rev().take(120).copied().collect::<Vec<_>>().into_iter().rev().collect(),
                gpu_model,
                gpu_load_pct,
                gpu_render_ms,
                gpu_temp_c: sensors.gpu_temp_c,
                gpu_power_w: sensors.gpu_power_w,
                gpu_clock_mhz: sensors.gpu_clock_mhz,
                cpu_model,
                cpu_load_pct: cpu_sample.map(|(_, pc, _)| pc.round() as u32),
                cpu_thread_ms,
                cpu_clock_mhz: sensors.cpu_mhz,
                cpu_latency: latency_simple,
                draws: (!draws.is_nan()).then(|| draws.round() as u32),
                copy_mb: (!copied.is_nan()).then_some(copied),
                timing_note,
                gpu_busy_frac,
                cpu_lead_frac,
                wait_frac,
                vram_used,
                vram_budget,
                vram_total,
                shared_used,
                shared_budget,
                pools,
                pipe_res,
                pipe_upscaler: crate::dlss::overlay_summary(),
                pipe_rt: rt_s,
                pipe_fg: crate::dlssfg::overlay_summary(),
                pipe_latency: format!("{} / {}", reflex_summary, crate::host::sync_mode_short()),
            }
        }

        fn panel(&self) -> Panel {
            let each = crate::dlssfg::generated_each();
            let xess = crate::xefg::status().map(|(_, shown_each)| shown_each);
            let shown = match (self.presents.front(), self.presents.back()) {
                (Some(&(t0, c0)), Some(&(t1, c1))) if (each > 0 || xess.is_some()) && t1 > t0 => {
                    Some((c1.saturating_sub(c0)) as f64 / t1.duration_since(t0).as_secs_f64())
                }
                _ => None,
            };
            let (mut n, mut sum) = (0u32, 0.0f32);
            for &ms in self.times.iter().rev() {
                if sum >= RATE_OVER_MS {
                    break;
                }
                (n, sum) = (n + 1, sum + ms);
            }
            let longest = self.times.iter().copied().fold(0.0f32, f32::max);
            let fg_summary = crate::dlssfg::overlay_summary();
            let reflex_summary = crate::reflex::overlay_summary();
            let fw_stats = crate::framewarp::overlay_stats();
            let latency_label = if let Some(fw) = fw_stats
                && fw.trusted
                && fw.backend != 0
            {
                format!("Warp {:.1}ms", fw.age_ms)
            } else {
                reflex_summary.to_owned()
            };
            let up_summary = crate::dlss::overlay_summary();
            let vmem = crate::host::host().and_then(|h| h.video_memory_groups());

            if Size::of(self.toggles) == Size::Simple {
                // Simple strip: strictly 4 core telemetry values horizontally (FPS (FG), Frame ms, Latency, Avg FPS).
                let avg_fps = if !self.minute.is_empty() && self.minute_ms > 0.0 {
                    format!("{:.0}", self.minute.len() as f32 * 1000.0 / self.minute_ms)
                } else if n > 0 && sum > 0.0 {
                    format!("{:.0}", n as f32 * 1000.0 / sum)
                } else {
                    "n/a".into()
                };
                let (fps_val, ms_val) = if n > 0 && sum > 0.0 {
                    let base = n as f32 * 1000.0 / sum;
                    let fps_s = match shown {
                        Some(fg_fps) => format!("{base:.0} ({fg_fps:.0})"),
                        None => format!("{base:.0}"),
                    };
                    (fps_s, format!("{:.1} ms", sum / n as f32))
                } else {
                    ("n/a".into(), "n/a".into())
                };
                let fg_note = if shown.is_some() { Tone::Rgb(super::super::ok_rgb()) } else { Tone::Heading };

                let head = vec![
                    span(0, "NYXIE", Tone::Heading),
                    span(9, "|", Tone::Dim),
                    span(11, "FPS", Tone::Dim),
                    span(31, "FRAME TIME", Tone::Dim),
                    span(49, "LATENCY", Tone::Dim),
                    span(71, "AVG FPS", Tone::Dim),
                ];
                let vals = vec![
                    span(0, crate::console::current().name(), Tone::Dim),
                    span(9, "|", Tone::Dim),
                    span(11, clip(&fps_val, 18), fg_note),
                    span(31, ms_val, Tone::Value),
                    span(49, clip(&latency_label, 19), Tone::Value),
                    span(71, format!("{avg_fps} fps"), Tone::Value),
                ];
                return Panel {
                    columns: SIMPLE_COLUMNS,
                    rows: vec![
                        Row { band: Band::Head, spans: head },
                        Row { band: Band::Rule, spans: Vec::new() },
                        Row { band: Band::Plain, spans: vals },
                    ],
                };
            }

            let sections = super::Sections::active();
            let sensors = super::super::super::sys_telemetry::snapshot();
            let adapter = super::super::super::sys_telemetry::adapter_meta();
            let (mods_loaded, audio_desc) = super::super::super::sys_telemetry::runtime_meta();

            let mut head = Vec::new();
            let frame_ms_now = if n > 0 && sum > 0.0 { Some(sum / n as f32) } else { None };
            if let Some(ms_f) = frame_ms_now {
                let rate = format!("{:.0}", 1000.0 / ms_f);
                let mut after = rate.chars().count() as u16 * 2 + 1;
                head.push(span(0, rate, Tone::Heading));
                if let Some(shown) = shown {
                    let shown = format!("({shown:.0})");
                    let width = shown.chars().count() as u16;
                    head.push(span(after, shown, Tone::Rgb(super::super::ok_rgb())));
                    after += width + 1;
                }
                head.push(span(after, "fps", Tone::Dim));
                after += 4;
                head.push(span(after, format!("{ms_f:.1}ms"), Tone::Value));
            } else {
                head.push(span(0, "n/a", Tone::Dim));
                head.push(span(4, "fps", Tone::Dim));
            }
            if sections.pacing {
                let lows = super::frame_lows(self.minute.iter().copied());
                let p95_jit = super::frame_p95_and_jitter(self.minute.iter().copied());
                let low_str = match (lows, p95_jit) {
                    (Some([one, tenth, max_ms]), Some((p95, jit))) => format!(
                        "1% {:.0}  0.1% {:.0}  P95 {p95:.1}  Jit +-{jit:.1}  Max {max_ms:.0}",
                        1000.0 / one.max(0.001),
                        1000.0 / tenth.max(0.001)
                    ),
                    (Some([one, tenth, max_ms]), None) => format!(
                        "1% {:.0}  0.1% {:.0}  Max {max_ms:.0}ms",
                        1000.0 / one.max(0.001),
                        1000.0 / tenth.max(0.001)
                    ),
                    (None, Some((p95, jit))) => format!("P95 {p95:.1}ms  Jit +-{jit:.1}ms"),
                    (None, None) => "P95 n/a  Jit n/a".into(),
                };
                head.push(span(29, clip(&low_str, 58), Tone::Value));
            }
            let [made, loaded, making, waiting] = crate::pipeline::host_counts();
            let right_meta = if sections.pipelines && waiting > 0 {
                format!("PSO {} (+{} build) | {}", made + loaded, making, crate::console::current().name())
            } else if sections.pipelines {
                format!("PSO {} | {}", made + loaded, crate::console::current().name())
            } else {
                crate::console::current().name().to_owned()
            };
            let rw_meta = right_meta.chars().count() as u16;
            let meta_tone = if sections.pipelines && waiting > 0 { Tone::Fixed } else { Tone::Dim };
            head.push(span(COLUMNS.saturating_sub(rw_meta), right_meta, meta_tone));

            let mut rows = vec![Row { band: Band::Head, spans: head }];

            if sections.graph {
                let mut sorted: Vec<f32> = self.times.iter().copied().collect();
                sorted.sort_by(f32::total_cmp);
                let median = sorted.get(sorted.len() / 2).copied().unwrap_or(0.0);
                let top = longest.max(1000.0 / 30.0);
                let bars = self
                    .times
                    .iter()
                    .map(|&ms| {
                        let tone = if ms > 1.5 * median { Tone::Fixed } else { Tone::Value };
                        ((ms / top * 255.0).clamp(0.0, 255.0) as u8, tone)
                    })
                    .collect();
                rows.push(Row { band: Band::Bars(bars), spans: Vec::new() });
            }
            rows.push(Row { band: Band::Rule, spans: Vec::new() });

            let [busy, copied, draws] = [&BUSY, &COPIED, &DRAWS].map(|v| f32::from_bits(v.load(Ordering::Relaxed)));
            let cpu_sample = super::cpu_percent();
            let mut gpu_ms_opt = None;
            let mut cpu_ms_opt = None;

            let mut col_a = Vec::new();
            if sections.cpu {
                let cache_note = if sensors.l3_cache_kb >= 1024 {
                    format!(" L3 {}M", sensors.l3_cache_kb / 1024)
                } else if sensors.l2_cache_kb >= 1024 {
                    format!(" L2 {}M", sensors.l2_cache_kb / 1024)
                } else if sensors.l1_cache_kb > 0 {
                    format!(" L1 {}K", sensors.l1_cache_kb)
                } else {
                    String::new()
                };
                let cpu_hdr = if sensors.cpu_name.is_empty() {
                    format!("CPU  {}C/{}T{}", sensors.physical_cores, sensors.logical_cores, cache_note)
                } else {
                    format!(
                        "CPU  {} ({}C/{}T{})",
                        sensors.cpu_name, sensors.physical_cores, sensors.logical_cores, cache_note
                    )
                };
                col_a.push(Cell::header(cpu_hdr));
                if let Some((own, pc, busiest)) = cpu_sample {
                    let tone = if pc >= 90.0 { Tone::Fixed } else { Tone::Value };
                    col_a.push(Cell::row("CPU Usage", format!("App {own:.0}%  PC {pc:.0}%"), tone));
                    let peak_str = busiest.map_or_else(|| "n/a".into(), |b| format!("{b:.0}%"));
                    let clk_str = sensors
                        .cpu_mhz
                        .map_or_else(|| "n/a".into(), |m| format!("{m} MHz"));
                    if let (Some(b), Some(ms_f)) = (busiest, frame_ms_now) {
                        cpu_ms_opt = Some(ms_f * (b / 100.0));
                    }
                    let peak_tone = if busiest.is_some_and(|b| b >= 90.0) { Tone::Fixed } else { Tone::Value };
                    col_a.push(Cell::row("Thread / Clk", format!("{peak_str}  {clk_str}"), peak_tone));
                } else {
                    col_a.push(Cell::row("CPU Usage", "sampling...", Tone::Dim));
                    let clk_str = sensors.cpu_mhz.map_or_else(|| "n/a".into(), |m| format!("{m} MHz"));
                    col_a.push(Cell::row("CPU Clock", clk_str, Tone::Value));
                }
                col_a.push(Cell::row("CPU Temp/Pwr", "n/a  n/a", Tone::Dim));
            }
            if sections.memory {
                let proc_gb = gb(crate::host::private_resident());
                let ram_val = if sensors.sys_ram_total > 0 {
                    format!("App {proc_gb:.1}  PC {:.1}/{:.0} GB", gb(sensors.sys_ram_used), gb(sensors.sys_ram_total))
                } else {
                    format!("App {proc_gb:.1} GB")
                };
                col_a.push(Cell::row("System RAM", ram_val, Tone::Value));
            }
            if sections.pacing {
                col_a.push(Cell::row("Latency", format!("{latency_label} | {}", crate::host::sync_mode_short()), Tone::Value));
                if let Some(fw) = fw_stats {
                    for (label, val, tone) in framewarp_rows(fw) {
                        col_a.push(Cell::row(label, val, tone));
                    }
                }
            }

            let mut col_b = Vec::new();
            if sections.gpu {
                let gpu_title = adapter
                    .map(|m| format!("GPU  {}", m.short_name))
                    .unwrap_or_else(|| "GPU SILICON".into());
                col_b.push(Cell::header(gpu_title));
                let draws_s = if !draws.is_nan() { format!("{draws:.0}/f") } else { "n/a".into() };
                let busy_s = if !busy.is_nan() {
                    if let Some(ms_f) = frame_ms_now {
                        gpu_ms_opt = Some(ms_f * (busy / 100.0));
                    }
                    format!("{busy:.0}%  {draws_s}")
                } else if let Some(u) = sensors.gpu_util_pct {
                    if let Some(ms_f) = frame_ms_now {
                        gpu_ms_opt = Some(ms_f * (u as f32 / 100.0));
                    }
                    format!("{u}%  {draws_s}")
                } else {
                    format!("n/a  {draws_s}")
                };
                col_b.push(Cell::row("Load / Draws", busy_s, Tone::Value));
                let temp_s = sensors.gpu_temp_c.map_or_else(|| "n/a".into(), |t| format!("{t} C"));
                let pwr_s = sensors.gpu_power_w.map_or_else(|| "n/a".into(), |w| format!("{w:.0} W"));
                let therm_tone = if sensors.gpu_temp_c.is_some_and(|t| t >= 84) {
                    Tone::Fixed
                } else if sensors.gpu_temp_c.is_none() && sensors.gpu_power_w.is_none() {
                    Tone::Dim
                } else {
                    Tone::Value
                };
                col_b.push(Cell::row("Thermal/Pwr", format!("{temp_s}  {pwr_s}"), therm_tone));
                let core_s = sensors.gpu_clock_mhz.map_or_else(|| "n/a".into(), |m| format!("{m}"));
                let mem_s = sensors.mem_clock_mhz.map_or_else(|| "n/a".into(), |m| format!("{m}"));
                let mb_s = if !copied.is_nan() { format!("{copied:.1} MB/f") } else { "n/a".into() };
                col_b.push(Cell::row("Clocks / Bus", format!("{core_s}/{mem_s}MHz  {mb_s}"), Tone::Value));
            }
            if sections.memory
                && let Some(g) = vmem
            {
                let target = crate::cardmem::figures().map(|f| f.target());
                let (vtext, vtone) = vram_compact(g[0][1], target, g[0][0]);
                col_b.push(Cell::row("VRAM Pool", vtext, vtone));
                let stone = if g[1][1] > g[1][0] { Tone::Fixed } else { Tone::Value };
                col_b.push(Cell::row("Shared Spill", format!("{:.1} / {:.1} GB", gb(g[1][1]), gb(g[1][0])), stone));
            }

            let mut col_c = Vec::new();
            if sections.sources {
                col_c.push(Cell::header("ACTIVE PIPELINE"));
                let scale_str = match crate::dlss::dispatch_sizes() {
                    Some([rw, rh, ow, oh]) if ow > 0 => {
                        let pct = ((f64::from(rw) / f64::from(ow)) * 100.0).round() as u32;
                        format!("{rw}x{rh}>{ow}x{oh} {pct}%")
                    }
                    _ => "Native / Title".into(),
                };
                col_c.push(Cell::row("Resolution", scale_str, Tone::Value));
                col_c.push(Cell::row("Upscaler", up_summary, Tone::Value));
                let rt_s = if crate::rt::is_off() {
                    "Off".into()
                } else {
                    let tier = adapter.map_or("DXR", |m| m.rt_tier);
                    format!("{tier} {}", crate::rr::overlay_summary())
                };
                let hdr_s = if crate::hdr::hdr_active() { "HDR10" } else { "SDR" };
                col_c.push(Cell::row("Ray Trace", format!("{rt_s} | {hdr_s}"), Tone::Value));
                let fg_tone = if fg_summary == "Off" { Tone::Dim } else { Tone::Rgb(super::super::ok_rgb()) };
                col_c.push(Cell::row("Frame Gen", fg_summary, fg_tone));
                let sharp_s = if crate::sharpen::strength() > 0.0 {
                    format!("{} {:.1}", crate::sharpen::mode().label(), crate::sharpen::strength())
                } else {
                    "Sharp Off".into()
                };
                let (mip_s, af) = crate::mip_bias::overlay_summary();
                let af_s = af.map_or_else(|| "AF:Game".into(), |n| format!("AF:{n}x"));
                col_c.push(Cell::row("Filter / MIP", format!("{sharp_s} {af_s} {mip_s}"), Tone::Value));
                let aud = if audio_desc.is_empty() { "opus".into() } else { audio_desc };
                col_c.push(Cell::row("Mods / Audio", format!("Mods {mods_loaded} | {aud}"), Tone::Dim));
            }

            if !col_a.is_empty() || !col_b.is_empty() || !col_c.is_empty() {
                let a = if col_a.is_empty() { vec![Cell::blank()] } else { col_a };
                let b = if col_b.is_empty() { vec![Cell::blank()] } else { col_b };
                let c = if col_c.is_empty() { vec![Cell::blank()] } else { col_c };
                push_columns(&mut rows, [&a, &b, &c], 36);
            }

            if let (Some(gms), Some(cms)) = (gpu_ms_opt, cpu_ms_opt)
                && (gms + cms) > 0.05
            {
                let tot = gms + cms;
                let g_share = ((gms / tot) * f32::from(u16::MAX)).clamp(0.0, f32::from(u16::MAX)) as u16;
                let c_share = u16::MAX.saturating_sub(g_share);
                rows.push(Row {
                    band: Band::Meter {
                        parts: vec![(g_share, super::super::accent_rgb()), (c_share, [245, 158, 11])],
                        mark: Some(u16::MAX / 2),
                        thick: 3,
                    },
                    spans: vec![span(0, format!("Balance GPU {gms:.1}ms vs CPU {cms:.1}ms"), Tone::Dim)],
                });
            }

            if sections.memory
                && let Some(g) = vmem
            {
                rows.push(Row { band: Band::Rule, spans: Vec::new() });
                memory_horizontal(&mut rows, g[0][0], g[0][1]);
            }

            Panel { columns: COLUMNS, rows }
        }
    }

    /// Formats 1–2 compact Reflex 2 Frame Warp rows guaranteed to fit in [`COLUMNS`] (30).
    fn framewarp_rows(fw: crate::framewarp::OverlayStats) -> Vec<(&'static str, String, Tone)> {
        let mut out = Vec::with_capacity(2);
        if fw.missing_dll {
            out.push(("frame warp", "no latewarp DLL".into(), Tone::Fixed));
            return out;
        }
        if !fw.trusted {
            out.push(("frame warp", "calibrating".into(), Tone::Dim));
            return out;
        }
        if fw.backend == 0 && fw.warped_frames == 0 {
            out.push(("frame warp", "Reflex 2 ready".into(), Tone::Dim));
            return out;
        }
        out.push(("frame warp", "Reflex 2".into(), Tone::Rgb(super::super::ok_rgb())));
        out.push(("input age", format!("{:.1} ms", fw.age_ms), Tone::Value));
        let gpu_ms = fw.gpu_us as f64 / 1000.0;
        out.push(("warp gpu", format!("{gpu_ms:.2} ms  {:.1} deg", fw.warp_deg), Tone::Value));
        out
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::framewarp::OverlayStats;

        #[test]
        fn vram_rows_distinguish_target_from_dxgi_budget() {
            let rows = vram_rows(10 << 30, Some(8 << 30), 9 << 30);
            assert_eq!(rows[0], line("VRAM", "used 10.0  target 8.0 GB", Tone::Fixed));
            assert_eq!(rows[1], line("DXGI budget", "9.0 GB", Tone::Value));
            let rows = vram_rows(9 << 30, Some(8 << 30), 9 << 30);
            assert_eq!(rows[0].spans[1].tone, Tone::Value);
            let rows = vram_rows(8 << 30, None, 9 << 30);
            assert_eq!(rows[0], line("VRAM", "used 8.0 GB", Tone::Value));
        }

        #[test]
        fn vram_rows_fit_columns() {
            for capacity in [96u64, 128, 192] {
                for row in vram_rows(capacity << 30, Some((capacity - 6) << 30), (capacity - 1) << 30) {
                    let value = &row.spans[1];
                    assert!(row.spans[0].text.len() < value.column as usize);
                    assert_eq!(value.column as usize + value.text.len(), 30);
                }
            }
        }

        #[test]
        fn framewarp_overlay_rows_fit_columns() {
            let cases = [
                OverlayStats {
                    backend: 0,
                    missing_dll: true,
                    trusted: false,
                    gpu_us: 0,
                    age_ms: 0.0,
                    warp_deg: 0.0,
                    warped_frames: 0,
                },
                OverlayStats {
                    backend: 0,
                    missing_dll: false,
                    trusted: false,
                    gpu_us: 0,
                    age_ms: 0.0,
                    warp_deg: 0.0,
                    warped_frames: 0,
                },
                OverlayStats {
                    backend: 1,
                    missing_dll: false,
                    trusted: true,
                    gpu_us: 120,
                    age_ms: 21.6,
                    warp_deg: 1.4,
                    warped_frames: 100,
                },
            ];
            for stats in cases {
                for (label, value, _) in framewarp_rows(stats) {
                    assert!(
                        label.len() + 1 + value.len() <= 36,
                        "row too wide: '{label}' + '{value}' > 36"
                    );
                }
            }
        }

        #[test]
        fn horizontal_simple_and_full_panels_fit_column_bounds() {
            let mut s = Sampler::new(1, Instant::now());
            for ms in [8.1f32, 8.4, 8.2, 8.5, 8.0] {
                s.times.push_back(ms);
            }
            let simple = s.panel();
            assert_eq!(simple.columns, SIMPLE_COLUMNS);
            assert!(simple.rows.len() <= 4);
            for row in &simple.rows {
                for sp in &row.spans {
                    assert!(sp.column <= simple.columns, "span start past width: {:?}", sp);
                }
            }

            s.toggles = 2;
            let full = s.panel();
            assert_eq!(full.columns, COLUMNS);
            assert!(full.rows.len() <= 20);
            let joined: Vec<String> = full
                .rows
                .iter()
                .flat_map(|r| r.spans.iter().map(|sp| sp.text.clone()))
                .collect();
            assert!(joined.iter().any(|t| t.contains("n/a")), "expected n/a when sensor absent");
            for row in &full.rows {
                for sp in &row.spans {
                    assert!(sp.column <= full.columns, "full span start past width: {:?}", sp);
                }
            }
        }

        #[test]
        fn sections_parser_filters_subsets() {
            let s = super::super::Sections::parse("pacing,gpu");
            assert!(s.pacing && s.gpu && !s.cpu && !s.graph && !s.memory && !s.sources);
            assert_eq!(super::super::Sections::parse("all"), super::super::Sections::all());
        }

        #[test]
        fn frame_p95_and_jitter_match_statistics() {
            assert_eq!(super::super::frame_p95_and_jitter([8.0f32, 9.0, 10.0]), None);
            let samples: Vec<f32> = (1..=20).map(|v| v as f32).collect();
            let (p95, jit) = super::super::frame_p95_and_jitter(samples).unwrap();
            assert_eq!(p95, 19.0);
            assert!((jit - 5.766281).abs() < 0.01);
        }
    }
}
