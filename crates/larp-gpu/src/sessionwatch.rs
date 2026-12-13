//! Session watch: minute-by-minute and scene-break memory/latency attribution.

use std::sync::{Mutex, OnceLock};

const WORLD_DRAWS: f64 = 1000.0;
const BREAK_DRAWS: f64 = 500.0;
const BREAK_SAMPLES: u32 = 3;
const SETTLE: u32 = 20;
const BEFORE: usize = 30;
const EVERY: f64 = 60.0;
const MINUTE_LEAST: u32 = 20;
const COLLAPSE_TIMES: f64 = 4.0;
const COLLAPSE_LEAST_MS: f64 = 20.0;
const NEAR_TIMES: f64 = 2.0;
const SAID_FROM_MB: i64 = 8;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Figure {
    pub(crate) name: &'static str,
    pub(crate) value: i64,
    pub(crate) bytes: bool,
}

impl Figure {
    pub(crate) fn bytes(name: &'static str, value: u64) -> Self {
        Self {
            name,
            value: value as i64,
            bytes: true,
        }
    }

    pub(crate) fn count(name: &'static str, value: u64) -> Self {
        Self {
            name,
            value: value as i64,
            bytes: false,
        }
    }

    fn said(&self) -> i64 {
        if self.bytes { self.value >> 20 } else { self.value }
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Sample {
    pub(crate) secs: f64,
    pub(crate) fps: f64,
    pub(crate) gpu_ms: f64,
    pub(crate) draws: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Line {
    Info(String),
    Warn(String),
}

#[derive(Debug, Clone, Copy, Default)]
struct Mean {
    fps: f64,
    gpu_ms: f64,
    n: u32,
}

impl Mean {
    fn add(&mut self, s: &Sample) {
        self.fps += s.fps;
        self.gpu_ms += s.gpu_ms;
        self.n += 1;
    }

    fn fps(&self) -> f64 {
        if self.n == 0 { 0.0 } else { self.fps / f64::from(self.n) }
    }

    fn gpu_ms(&self) -> f64 {
        if self.n == 0 { 0.0 } else { self.gpu_ms / f64::from(self.n) }
    }
}

struct Break {
    before: Mean,
    figures: Vec<Figure>,
    secs: f64,
    started_at: f64,
    ended_at: f64,
    after: Mean,
}

#[derive(Default)]
pub(crate) struct Watch {
    now: f64,
    written: f64,
    minutes: u32,
    minute: Mean,
    best: Option<Mean>,
    last: Option<Vec<Figure>>,
    near: Option<(u32, Vec<Figure>)>,
    collapsed: bool,
    recent: Vec<Sample>,
    low: u32,
    low_secs: f64,
    low_started_at: f64,
    low_ended_at: f64,
    low_figures: Option<Vec<Figure>>,
    world_seen: bool,
    open: Option<Break>,
    breaks: u32,
}

fn changes(from: &[Figure], to: &[Figure]) -> String {
    let mut list: Vec<(i64, String)> = to
        .iter()
        .filter_map(|t| {
            let f = from.iter().find(|f| f.name == t.name)?;
            let d = t.said() - f.said();
            let least = if t.bytes { SAID_FROM_MB } else { 1 };
            (d.abs() >= least).then(|| (d, format!("{} {:+} (now {})", t.name, d, t.said())))
        })
        .collect();
    list.sort_by_key(|(d, _)| std::cmp::Reverse(d.abs()));
    if list.is_empty() {
        "nothing by 8 MB or more".to_owned()
    } else {
        list.into_iter().map(|(_, s)| s).collect::<Vec<_>>().join(", ")
    }
}

fn all(from: Option<&[Figure]>, to: &[Figure]) -> String {
    to.iter()
        .filter(|t| t.value != 0)
        .map(|t| {
            let d = from
                .and_then(|f| f.iter().find(|f| f.name == t.name))
                .map(|f| t.said() - f.said());
            match d {
                Some(d) if d != 0 => format!("{} {} ({:+})", t.name, t.said(), d),
                _ => format!("{} {}", t.name, t.said()),
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

impl Watch {
    pub(crate) fn feed(&mut self, s: Sample, figures: &mut dyn FnMut() -> Vec<Figure>) -> Vec<Line> {
        let mut lines = Vec::new();
        self.now += s.secs;
        if s.draws >= WORLD_DRAWS {
            self.world(s, figures, &mut lines);
        } else if s.draws < BREAK_DRAWS && self.world_seen {
            if self.low == 0 {
                self.low_figures = Some(figures());
                self.low_secs = 0.0;
                self.low_started_at = self.now - s.secs;
            }
            self.low += 1;
            self.low_secs += s.secs;
            self.low_ended_at = self.now;
            if let Some(open) = self.open.as_mut() {
                open.secs += s.secs;
                open.ended_at = self.low_ended_at;
                open.after = Mean::default();
            }
        } else if s.draws < WORLD_DRAWS {
            if self.low > 0 {
                self.low_ended_at = self.now;
            }
            if let Some(open) = self.open.as_mut() {
                open.ended_at = self.now;
            }
        }
        if self.now - self.written >= EVERY {
            self.minute_line(figures, &mut lines);
        }
        lines
    }

    fn world(&mut self, s: Sample, figures: &mut dyn FnMut() -> Vec<Figure>, lines: &mut Vec<Line>) {
        self.world_seen = true;
        if self.low >= BREAK_SAMPLES && self.open.is_none() {
            let mut before = Mean::default();
            self.recent.iter().for_each(|r| before.add(r));
            self.open = Some(Break {
                before,
                figures: self.low_figures.take().unwrap_or_default(),
                secs: self.low_secs,
                started_at: self.low_started_at,
                ended_at: self.low_ended_at,
                after: Mean::default(),
            });
        }
        self.low = 0;
        self.low_started_at = 0.0;
        self.low_ended_at = 0.0;
        self.minute.add(&s);
        if let Some(open) = self.open.as_mut() {
            open.after.add(&s);
        }
        if let Some(b) = self.open.take_if(|o| o.after.n >= SETTLE) {
            self.breaks += 1;
            let now = figures();
            lines.push(Line::Info(format!(
                "session watch: scene break {} ({:.0} s with under {BREAK_DRAWS:.0} draws a frame; \
                 window watch+{:.1}..+{:.1} s; reported watch+{:.1} s: a load, a menu or a cut to black) \
                 and {SETTLE} s of the world since: before it {:.1} fps with {:.1} ms a frame waiting for \
                 the GPU, after it {:.1} fps with {:.1} ms; changed across it, MB: {}",
                self.breaks,
                b.secs,
                b.started_at,
                b.ended_at,
                self.now,
                b.before.fps(),
                b.before.gpu_ms(),
                b.after.fps(),
                b.after.gpu_ms(),
                changes(&b.figures, &now),
            )));
            self.recent.clear();
        }
        if self.recent.len() == BEFORE {
            self.recent.remove(0);
        }
        self.recent.push(s);
    }

    fn minute_line(&mut self, figures: &mut dyn FnMut() -> Vec<Figure>, lines: &mut Vec<Line>) {
        self.written = self.now;
        self.minutes += 1;
        let now = figures();
        let m = std::mem::take(&mut self.minute);
        let world = if m.n == 0 {
            "no second of it in the world".to_owned()
        } else {
            format!(
                "in the world {:.1} fps with {:.1} ms a frame waiting for the GPU",
                m.fps(),
                m.gpu_ms()
            )
        };
        let best = self.best.map_or_else(String::new, |b| {
            format!(" (the run's best minute: {:.1} fps with {:.1} ms)", b.fps(), b.gpu_ms())
        });
        lines.push(Line::Info(format!(
            "session watch (LARP_SESSION_WATCH=0 for none): minute {}: {world}{best}; MB and counts now, \
             with the change since the last line: {}",
            self.minutes,
            all(self.last.as_deref(), &now),
        )));
        if m.n >= MINUTE_LEAST {
            let best = *self.best.get_or_insert(m);
            let near = m.gpu_ms() < COLLAPSE_LEAST_MS || m.gpu_ms() <= best.gpu_ms() * NEAR_TIMES;
            let collapsed = m.gpu_ms() >= COLLAPSE_LEAST_MS && m.gpu_ms() >= best.gpu_ms() * COLLAPSE_TIMES;
            if collapsed && !self.collapsed {
                let since = self.near.as_ref().map_or_else(
                    || "no earlier minute of this run was near the best".to_owned(),
                    |(minute, then)| {
                        format!(
                            "changed since minute {minute}, the last near the best, MB: {}",
                            changes(then, &now)
                        )
                    },
                );
                lines.push(Line::Warn(format!(
                    "session watch: frames wait for the GPU {:.1} ms in the world this minute, {:.0} times the \
                     run's best minute ({:.1} ms): {:.1} fps against {:.1}. When this stays, also in a menu, \
                     the system has likely moved memory of the layer's off the card (card use at budget). {since}",
                    m.gpu_ms(),
                    m.gpu_ms() / best.gpu_ms().max(0.1),
                    best.gpu_ms(),
                    m.fps(),
                    best.fps(),
                )));
            }
            if collapsed || near {
                self.collapsed = collapsed;
            }
            if near {
                self.near = Some((self.minutes, now.clone()));
            }
            if m.gpu_ms() < best.gpu_ms() {
                self.best = Some(m);
            }
        }
        self.last = Some(now);
    }
}

fn flag_on(value: Option<&std::ffi::OsStr>) -> bool {
    value
        .and_then(|v| v.to_str())
        .map(str::trim)
        .is_none_or(|v| {
            v != "0"
                && !v.eq_ignore_ascii_case("off")
                && !v.eq_ignore_ascii_case("false")
                && !v.eq_ignore_ascii_case("no")
        })
}

fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| flag_on(std::env::var_os("LARP_SESSION_WATCH").as_deref()))
}

fn figures() -> Vec<Figure> {
    use crate::hostmem::Place;
    let a = crate::hostmem::now();
    let card = a.total(Place::Card);
    let mut out = Vec::with_capacity(24);
    if let Some([own, shared]) =
        crate::host::host_if_initialized().and_then(|h| h.video_memory_groups())
    {
        out.push(Figure::bytes("the card's own in use", own[1]));
        out.push(Figure::bytes("its budget", own[0]));
        out.push(Figure::bytes("the PC's shared with the card in use", shared[1]));
        out.push(Figure {
            name: "on the card in no pool",
            value: own[1] as i64 - card as i64,
            bytes: true,
        });
    }
    out.push(Figure::bytes("the layer's pools on the card", card));
    for (pool, bytes) in a.largest(Place::Card) {
        out.push(Figure::bytes(pool.name(), bytes));
    }
    out.push(Figure::bytes("kept mip textures (of the streamed)", crate::mips::kept_bytes()));
    out.push(Figure::bytes("free in the layer's heaps on the card", a.free[Place::Card as usize]));
    out.push(Figure::bytes("free in the streamed textures' heaps", a.streamed_free));
    out.push(Figure::bytes("the layer's in the PC's memory", a.total(Place::Pc)));
    let [.., heaps, released] = crate::heaps::counts();
    out.push(Figure::count("heaps of placed buffers held", heaps));
    out.push(Figure::count("heaps of placed buffers released", released));
    out.push(Figure::bytes("the process's commit", crate::host::private_bytes()));
    if let Some((used, _)) = crate::host::system_commit() {
        out.push(Figure::bytes("the system's commit", used));
    }
    out
}

pub(crate) fn second(secs: f64, fps: f64, gpu_ms: f64, draws: f64) {
    if !enabled() {
        return;
    }
    static WATCH: Mutex<Option<Watch>> = Mutex::new(None);
    let lines = {
        let mut w = WATCH.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        w.get_or_insert_with(Watch::default).feed(
            Sample {
                secs,
                fps,
                gpu_ms,
                draws,
            },
            &mut figures,
        )
    };
    for line in lines {
        match line {
            Line::Info(l) => tracing::info!("{l}"),
            Line::Warn(l) => tracing::warn!("{l}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(fps: f64, gpu_ms: f64, draws: f64) -> Sample {
        Sample { secs: 1.0, fps, gpu_ms, draws }
    }

    fn run(w: &mut Watch, n: u32, sample: Sample, mb: (u64, u64), reads: &mut u32) -> Vec<Line> {
        let mut lines = Vec::new();
        for _ in 0..n {
            lines.extend(w.feed(sample, &mut || {
                *reads += 1;
                vec![
                    Figure::bytes("the card's own in use", mb.0 << 20),
                    Figure::bytes("streamed textures", mb.1 << 20),
                    Figure::count("heaps of placed buffers held", 3),
                ]
            }));
        }
        lines
    }

    #[test]
    fn the_switch_is_on_unless_turned_off() {
        use std::ffi::OsStr;
        assert!(flag_on(None));
        assert!(flag_on(Some(OsStr::new("1"))));
        for off in ["0", "off", "FALSE", " no "] {
            assert!(!flag_on(Some(OsStr::new(off))));
        }
    }

    #[test]
    fn a_minute_writes_one_line_and_reads_the_figures_once() {
        let (mut w, mut reads) = (Watch::default(), 0);
        assert!(run(&mut w, 59, s(60.0, 2.0, 5000.0), (6000, 3000), &mut reads).is_empty());
        assert_eq!(reads, 0);
        let lines = run(&mut w, 1, s(60.0, 2.0, 5000.0), (6000, 3000), &mut reads);
        assert_eq!(reads, 1);
        let [Line::Info(l)] = &lines[..] else { panic!("{lines:?}") };
        assert!(l.contains("minute 1: in the world 60.0 fps with 2.0 ms"), "{l}");
        let lines = run(&mut w, 60, s(58.0, 2.5, 5000.0), (6400, 3350), &mut reads);
        let [Line::Info(l)] = &lines[..] else { panic!("{lines:?}") };
        assert!(l.contains("the card's own in use 6400 (+400), streamed textures 3350 (+350)"), "{l}");
    }

    #[test]
    fn a_wait_that_steps_up_is_warned_once_with_what_changed_since_the_last_good_minute() {
        let (mut w, mut reads) = (Watch::default(), 0);
        assert_eq!(run(&mut w, 60, s(30.0, 2.0, 6000.0), (6000, 3000), &mut reads).len(), 1);
        assert_eq!(run(&mut w, 60, s(29.0, 3.0, 6000.0), (6500, 3400), &mut reads).len(), 1);
        let lines = run(&mut w, 60, s(5.0, 110.0, 8000.0), (6850, 3720), &mut reads);
        assert!(matches!(&lines[..], [Line::Info(_), Line::Warn(_)]));
        let lines = run(&mut w, 120, s(5.0, 115.0, 8000.0), (6850, 3720), &mut reads);
        assert!(lines.iter().all(|l| matches!(l, Line::Info(_))));
    }

    #[test]
    fn a_scene_break_is_summed_up_once_the_world_has_settled() {
        let (mut w, mut reads) = (Watch::default(), 0);
        assert!(run(&mut w, 30, s(30.0, 2.0, 6000.0), (6000, 3000), &mut reads).is_empty());
        assert!(run(&mut w, 8, s(30.0, 0.0, 90.0), (6000, 3000), &mut reads).is_empty());
        assert_eq!(reads, 1);
        assert!(run(&mut w, 19, s(12.0, 60.0, 7000.0), (6700, 3600), &mut reads).is_empty());
        let lines = run(&mut w, 1, s(12.0, 60.0, 7000.0), (6700, 3600), &mut reads);
        let [Line::Info(l)] = &lines[..] else { panic!("{lines:?}") };
        assert!(l.contains("scene break 1 (8 s with under 500 draws a frame"), "{l}");
        assert!(l.contains("the card's own in use +700 (now 6700)"), "{l}");
    }
}
