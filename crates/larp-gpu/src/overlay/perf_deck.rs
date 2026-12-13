//! Machined Carbon Industrial Instrument Deck rasterizer for the F9 overlay.
//! Matches the Nyxie Performance Telemetry Deck specification across both
//! `Simple` (horizontal compact strip) and `Full` (384px compact single-card).

use super::{Picture, font};

pub(super) const DECK_BG: [u8; 3] = [0x11, 0x13, 0x15];
pub(super) const DECK_PANEL: [u8; 3] = [0x15, 0x18, 0x1B];
pub(super) const DECK_WELL: [u8; 3] = [0x0C, 0x0E, 0x10];
pub(super) const DECK_HEADER: [u8; 3] = [0x18, 0x1B, 0x1F];
pub(super) const RULE: [u8; 3] = [0x25, 0x29, 0x2F];
pub(super) const RULE_SOFT: [u8; 3] = [0x1D, 0x20, 0x25];
pub(super) const RULE_STRONG: [u8; 3] = [0x35, 0x3B, 0x43];
pub(super) const TRACK_EMPTY: [u8; 3] = [0x1F, 0x24, 0x29];

pub(super) const INK_IVORY: [u8; 3] = [0xF3, 0xF3, 0xEE];
pub(super) const INK_SEC: [u8; 3] = [0xB5, 0xBA, 0xC2];
pub(super) const INK_MUTED: [u8; 3] = [0x79, 0x80, 0x8A];
pub(super) const INK_FAINT: [u8; 3] = [0x58, 0x60, 0x6B];

pub(super) const SIG_ORANGE: [u8; 3] = [0xE8, 0x5D, 0x2A];
pub(super) const SIG_SAGE: [u8; 3] = [0x44, 0xC4, 0x7D];
pub(super) const SIG_AMBER: [u8; 3] = [0xE2, 0xA8, 0x3B];
pub(super) const SIG_CRIMSON: [u8; 3] = [0xE2, 0x58, 0x56];
pub(super) const SIG_STEEL: [u8; 3] = [0x6B, 0xA3, 0xD6];

pub(super) const FULL_LOGICAL_W: u32 = 384;
pub(super) const SIMPLE_LOGICAL_H: u32 = 36;

/// Ordered 10-pool VRAM breakdown palette matching the HUD deck CSS tokens.
pub(super) const POOL_STREAMED: [u8; 3] = [0x5B, 0x9C, 0xF0];
pub(super) const POOL_TEXOBJ: [u8; 3] = [0xE5, 0x88, 0x45];
pub(super) const POOL_NOPOOL: [u8; 3] = [0x8E, 0x98, 0xA8];
pub(super) const POOL_FREE: [u8; 3] = [0x5A, 0x63, 0x70];
pub(super) const POOL_TITLECOPY: [u8; 3] = [0x4C, 0xC4, 0x7E];
pub(super) const POOL_GEOM: [u8; 3] = [0xA6, 0x7C, 0xEB];
pub(super) const POOL_FED: [u8; 3] = [0xDD, 0xBB, 0x48];
pub(super) const POOL_RT: [u8; 3] = [0xE4, 0x5D, 0x73];
pub(super) const POOL_BIND: [u8; 3] = [0x49, 0xC0, 0xC7];
pub(super) const POOL_FG: [u8; 3] = [0xD9, 0x78, 0xBE];

#[derive(Clone, Debug)]
pub(super) struct VramPoolEntry {
    pub name: &'static str,
    pub bytes: u64,
    pub color: [u8; 3],
}

#[derive(Clone, Debug)]
pub(super) struct DeckData {
    pub simple_mode: bool,
    pub console_profile: &'static str,
    pub base_fps: Option<u32>,
    pub fg_fps: Option<u32>,
    pub frame_ms: Option<f32>,
    pub avg_fps: Option<u32>,
    pub avg_fg_fps: Option<u32>,
    pub latency_simple: String,
    pub one_low_fps: Option<u32>,
    pub tenth_low_fps: Option<u32>,
    pub p95_fps: Option<u32>,
    pub longest_fps: Option<u32>,
    pub jitter_ms: Option<f32>,
    pub frame_times: Vec<f32>,

    pub gpu_model: String,
    pub gpu_load_pct: Option<u32>,
    pub gpu_render_ms: Option<f32>,
    pub gpu_temp_c: Option<u32>,
    pub gpu_power_w: Option<f32>,
    pub gpu_clock_mhz: Option<u32>,

    pub cpu_model: String,
    pub cpu_load_pct: Option<u32>,
    pub cpu_thread_ms: Option<f32>,
    pub cpu_clock_mhz: Option<u32>,
    pub cpu_latency: String,

    pub draws: Option<u32>,
    pub copy_mb: Option<f32>,
    pub timing_note: String,
    pub gpu_busy_frac: f32,
    pub cpu_lead_frac: f32,
    pub wait_frac: f32,

    pub vram_used: u64,
    pub vram_budget: u64,
    pub vram_total: u64,
    pub shared_used: u64,
    pub shared_budget: u64,
    pub pools: Vec<VramPoolEntry>,

    pub pipe_res: String,
    pub pipe_upscaler: String,
    pub pipe_rt: String,
    pub pipe_fg: String,
    pub pipe_latency: String,
}

const POLY_LEFT: [(f32, f32); 7] = [
    (11.0, 10.0),
    (22.0, 10.0),
    (34.0, 29.0),
    (27.0, 33.0),
    (20.0, 22.0),
    (20.0, 54.0),
    (11.0, 54.0),
];

const POLY_RIGHT: [(f32, f32); 7] = [
    (53.0, 54.0),
    (42.0, 54.0),
    (30.0, 35.0),
    (37.0, 31.0),
    (44.0, 42.0),
    (44.0, 10.0),
    (53.0, 10.0),
];

fn point_in_poly(x: f32, y: f32, poly: &[(f32, f32)]) -> bool {
    let mut inside = false;
    let n = poly.len();
    for i in 0..n {
        let (x1, y1) = poly[i];
        let (x2, y2) = poly[(i + 1) % n];
        if ((y1 > y) != (y2 > y)) && (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-6) + x1) {
            inside = !inside;
        }
    }
    inside
}

struct Canvas {
    width: u32,
    height: u32,
    scale: f32,
    pixels: Vec<[u8; 3]>,
}

impl Canvas {
    fn new(logical_w: f32, logical_h: f32, scale: f32, fill: [u8; 3]) -> Self {
        let width = (logical_w * scale).round().max(1.0) as u32;
        let height = (logical_h * scale).round().max(1.0) as u32;
        Self {
            width,
            height,
            scale,
            pixels: vec![fill; (width * height) as usize],
        }
    }

    fn sx(&self, v: f32) -> i32 {
        (v * self.scale).round() as i32
    }

    fn blend_px(&mut self, x: i32, y: i32, color: [u8; 3], alpha: f32) {
        if x < 0 || y < 0 || x >= self.width as i32 || y >= self.height as i32 || alpha <= 0.0 {
            return;
        }
        let a = alpha.clamp(0.0, 1.0);
        let idx = (y as u32 * self.width + x as u32) as usize;
        let under = self.pixels[idx];
        self.pixels[idx] = std::array::from_fn(|c| {
            (f32::from(under[c]) + (f32::from(color[c]) - f32::from(under[c])) * a)
                .round()
                .clamp(0.0, 255.0) as u8
        });
    }

    fn fill_rect_px(&mut self, x0: i32, y0: i32, w: i32, h: i32, color: [u8; 3]) {
        let xs = x0.max(0) as u32;
        let ys = y0.max(0) as u32;
        let xe = (x0 + w).max(0).min(self.width as i32) as u32;
        let ye = (y0 + h).max(0).min(self.height as i32) as u32;
        if xs >= xe || ys >= ye {
            return;
        }
        for y in ys..ye {
            let row = (y * self.width) as usize;
            self.pixels[row + xs as usize..row + xe as usize].fill(color);
        }
    }

    fn fill_rect(&mut self, x: f32, y: f32, w: f32, h: f32, color: [u8; 3]) {
        let x0 = (x * self.scale).round() as i32;
        let y0 = (y * self.scale).round() as i32;
        let x1 = ((x + w) * self.scale).round() as i32;
        let y1 = ((y + h) * self.scale).round() as i32;
        self.fill_rect_px(x0, y0, (x1 - x0).max(1), (y1 - y0).max(1), color);
    }

    fn stroke_rect(&mut self, x: f32, y: f32, w: f32, h: f32, color: [u8; 3]) {
        let x0 = (x * self.scale).round() as i32;
        let y0 = (y * self.scale).round() as i32;
        let x1 = ((x + w) * self.scale).round() as i32;
        let y1 = ((y + h) * self.scale).round() as i32;
        let t = (1.0 * self.scale).round().max(1.0) as i32;
        self.fill_rect_px(x0, y0, x1 - x0, t, color);
        self.fill_rect_px(x0, y1 - t, x1 - x0, t, color);
        self.fill_rect_px(x0, y0, t, y1 - y0, color);
        self.fill_rect_px(x1 - t, y0, t, y1 - y0, color);
    }

    fn hrule(&mut self, x: f32, y: f32, w: f32, color: [u8; 3]) {
        let t = (1.0 * self.scale).round().max(1.0) as i32;
        let x0 = self.sx(x);
        let y0 = self.sx(y);
        let pw = (w * self.scale).round().max(1.0) as i32;
        self.fill_rect_px(x0, y0, pw, t, color);
    }

    /// Anti-aliased line segment using Xiaolin Wu / distance sampling.
    fn draw_line_aa(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, thickness: f32, color: [u8; 3]) {
        let ax0 = x0 * self.scale;
        let ay0 = y0 * self.scale;
        let ax1 = x1 * self.scale;
        let ay1 = y1 * self.scale;
        let half_t = (thickness * self.scale * 0.5).max(0.55);

        let min_x = (ax0.min(ax1) - half_t - 1.0).floor() as i32;
        let max_x = (ax0.max(ax1) + half_t + 1.0).ceil() as i32;
        let min_y = (ay0.min(ay1) - half_t - 1.0).floor() as i32;
        let max_y = (ay0.max(ay1) + half_t + 1.0).ceil() as i32;

        let dx = ax1 - ax0;
        let dy = ay1 - ay0;
        let len_sq = dx * dx + dy * dy;

        for py in min_y..=max_y {
            for px in min_x..=max_x {
                let cx = px as f32 + 0.5;
                let cy = py as f32 + 0.5;
                let dist = if len_sq <= 1e-4 {
                    ((cx - ax0).powi(2) + (cy - ay0).powi(2)).sqrt()
                } else {
                    let t = (((cx - ax0) * dx + (cy - ay0) * dy) / len_sq).clamp(0.0, 1.0);
                    let proj_x = ax0 + t * dx;
                    let proj_y = ay0 + t * dy;
                    ((cx - proj_x).powi(2) + (cy - proj_y).powi(2)).sqrt()
                };
                let cov = (half_t + 0.5 - dist).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, cov);
                }
            }
        }
    }

    fn draw_split_n_logo(&mut self, x: f32, y: f32, size: f32) {
        let x0 = (x * self.scale).floor() as i32;
        let y0 = (y * self.scale).floor() as i32;
        let span = (size * self.scale).ceil() as i32;
        if span <= 0 {
            return;
        }
        let inv = 64.0 / (size * self.scale);
        for dy in 0..=span {
            for dx in 0..=span {
                let mut white = 0.0f32;
                let mut orange = 0.0f32;
                for sy in 0..3 {
                    for sx in 0..3 {
                        let vx = (dx as f32 + (sx as f32 + 0.5) / 3.0) * inv;
                        let vy = (dy as f32 + (sy as f32 + 0.5) / 3.0) * inv;
                        if point_in_poly(vx, vy, &POLY_LEFT) {
                            white += 1.0;
                        } else if point_in_poly(vx, vy, &POLY_RIGHT) {
                            orange += 1.0;
                        }
                    }
                }
                if white > 0.0 {
                    self.blend_px(x0 + dx, y0 + dy, INK_IVORY, white / 9.0);
                }
                if orange > 0.0 {
                    self.blend_px(x0 + dx, y0 + dy, SIG_ORANGE, orange / 9.0);
                }
            }
        }
    }

    /// Approximate horizontal cell width per character at logical glyph height `cap_h`.
    fn text_width(&self, text: &str, glyph_scale: f32) -> f32 {
        let advance = 11.5 * glyph_scale;
        text.chars().count() as f32 * advance
    }

    fn draw_text(&mut self, x: f32, y: f32, text: &str, glyph_scale: f32, color: [u8; 3]) -> f32 {
        let k = self.scale * glyph_scale;
        if k <= 0.05 {
            return 0.0;
        }
        let advance_logical = 11.5 * glyph_scale;
        let mut cursor = x;
        for c in text.chars() {
            if c != ' ' {
                let glyph = font::glyph(c);
                let x0 = (cursor * self.scale).floor() as i32;
                let y0 = (y * self.scale).floor() as i32;
                let gx_end = (10.0 * k).ceil() as i32;
                let gy_end = (font::HEIGHT as f32 * 2.0 * k).ceil() as i32;
                for dy in 0..gy_end {
                    let py = y0 + dy;
                    if py < 0 || py >= self.height as i32 {
                        continue;
                    }
                    let v0 = ((py as f32 - cursor_y_base(y, self.scale)) / k).clamp(0.0, 18.0);
                    let v1 = ((py as f32 + 1.0 - cursor_y_base(y, self.scale)) / k).clamp(0.0, 18.0);
                    let r_start = v0.floor() as usize;
                    let r_end = (v1.ceil() as usize).min(glyph.len());
                    for dx in 0..gx_end {
                        let px = x0 + dx;
                        if px < 0 || px >= self.width as i32 {
                            continue;
                        }
                        let u0 = ((px as f32 - cursor * self.scale) / k).clamp(0.0, 10.0);
                        let u1 = ((px as f32 + 1.0 - cursor * self.scale) / k).clamp(0.0, 10.0);
                        let area = (u1 - u0) * (v1 - v0);
                        if area <= 0.0 {
                            continue;
                        }
                        let c_start = u0.floor() as usize;
                        let c_end = (u1.ceil() as usize).min(glyph[0].len());
                        let mut cov = 0.0f32;
                        for gy in r_start..r_end {
                            let tall = v1.min(gy as f32 + 1.0) - v0.max(gy as f32);
                            for gx in c_start..c_end {
                                if glyph[gy][gx] {
                                    cov += tall * (u1.min(gx as f32 + 1.0) - u0.max(gx as f32));
                                }
                            }
                        }
                        let alpha = (cov / area).clamp(0.0, 1.0);
                        if alpha > 0.02 {
                            self.blend_px(px, py, color, alpha);
                        }
                    }
                }
            }
            cursor += advance_logical;
        }
        cursor - x
    }

    fn draw_text_right(&mut self, right_x: f32, y: f32, text: &str, glyph_scale: f32, color: [u8; 3]) {
        let w = self.text_width(text, glyph_scale);
        self.draw_text(right_x - w, y, text, glyph_scale, color);
    }

    fn into_picture(self) -> Picture {
        Picture {
            width: self.width,
            height: self.height,
            pixels: self.pixels,
        }
    }
}

#[inline]
fn cursor_y_base(y: f32, scale: f32) -> f32 {
    y * scale
}

pub(super) fn deck_logical_size(simple_mode: bool) -> (u32, u32) {
    if simple_mode {
        (430, SIMPLE_LOGICAL_H)
    } else {
        (FULL_LOGICAL_W, 434)
    }
}

pub(super) fn raster_deck(data: &DeckData, scale: f32) -> Picture {
    if data.simple_mode {
        raster_simple(data, scale)
    } else {
        raster_full(data, scale)
    }
}

fn raster_simple(data: &DeckData, scale: f32) -> Picture {
    let base_fps_s = data.base_fps.map_or_else(|| "n/a".into(), |v| format!("{v}"));
    let fg_s = data.fg_fps.map(|v| format!("({v})"));
    let lat_s = if data.latency_simple.is_empty() {
        "n/a".into()
    } else {
        data.latency_simple.clone()
    };
    let avg_base_s = data.avg_fps.map_or_else(|| "n/a".into(), |v| format!("{v}"));
    let avg_fg_s = data.avg_fg_fps.map(|v| format!("({v})"));

    let mut w = 12.0 + 13.0 + 6.0 + 36.0 + 14.0;
    let ks = 0.60;
    let vs = 0.72;
    let dummy = Canvas::new(1.0, 1.0, 1.0, DECK_HEADER);
    w += dummy.text_width("FPS ", ks) + dummy.text_width(&base_fps_s, vs);
    if let Some(fg) = &fg_s {
        w += dummy.text_width(fg, vs) + 3.0;
    }
    w += 14.0 + dummy.text_width("LATENCY ", ks) + dummy.text_width(&lat_s, vs);
    w += 14.0 + dummy.text_width("AVG FPS ", ks) + dummy.text_width(&avg_base_s, vs);
    if let Some(afg) = &avg_fg_s {
        w += dummy.text_width(afg, vs) + 3.0;
    }
    w += 14.0;

    let logical_w = w.max(360.0);
    let logical_h = SIMPLE_LOGICAL_H as f32;
    let mut c = Canvas::new(logical_w, logical_h, scale, DECK_HEADER);
    c.stroke_rect(0.0, 0.0, logical_w, logical_h, RULE_STRONG);

    // Split-N + NYXIE wordmark
    c.draw_split_n_logo(10.0, 11.0, 14.0);
    c.draw_text(28.0, 12.0, "NYXIE", 0.72, INK_IVORY);

    // Vertical rule
    c.fill_rect(72.0, 8.0, 1.0, logical_h - 16.0, RULE);

    let mut x = 83.0;
    x += c.draw_text(x, 13.0, "FPS ", ks, INK_MUTED);
    x += c.draw_text(x, 12.0, &base_fps_s, vs, INK_IVORY);
    if let Some(fg) = &fg_s {
        x += 2.0;
        x += c.draw_text(x, 12.0, fg, vs, SIG_SAGE);
    }

    x += 13.0;
    x += c.draw_text(x, 13.0, "LATENCY ", ks, INK_MUTED);
    x += c.draw_text(x, 12.0, &lat_s, vs, INK_IVORY);

    x += 13.0;
    x += c.draw_text(x, 13.0, "AVG ", ks, INK_MUTED);
    x += c.draw_text(x, 12.0, &avg_base_s, vs, INK_IVORY);
    if let Some(afg) = &avg_fg_s {
        x += 2.0;
        c.draw_text(x, 12.0, afg, vs, SIG_SAGE);
    }

    c.into_picture()
}

fn fmt_bytes_short(bytes: u64) -> String {
    let gb = bytes as f64 / f64::from(1u32 << 30);
    if gb >= 0.995 {
        format!("{gb:.1}G")
    } else {
        format!("{}M", bytes >> 20)
    }
}

fn clip_chars(s: &str, max: usize) -> String {
    let count = s.chars().count();
    if count <= max {
        s.to_owned()
    } else if max <= 2 {
        s.chars().take(max).collect()
    } else {
        let mut out: String = s.chars().take(max - 1).collect();
        out.push('~');
        out
    }
}

fn raster_full(data: &DeckData, scale: f32) -> Picture {
    let w = FULL_LOGICAL_W as f32;
    let pad = 11.0;
    let inner_w = w - 2.0 * pad;
    let total_h = 434.0;
    let mut c = Canvas::new(w, total_h, scale, DECK_BG);

    // 1. Header Bar (#181B1F) — ONLY Split-N + NYXIE on left and SERIES S/X pill on right
    c.fill_rect(0.0, 0.0, w, 28.0, DECK_HEADER);
    c.hrule(0.0, 27.0, w, RULE);
    c.draw_split_n_logo(pad, 7.0, 14.0);
    c.draw_text(pad + 20.0, 8.0, "NYXIE", 0.72, INK_IVORY);

    let badge_w = c.text_width(data.console_profile, 0.58) + 12.0;
    let badge_x = w - pad - badge_w;
    c.fill_rect(badge_x, 5.0, badge_w, 17.0, DECK_PANEL);
    c.stroke_rect(badge_x, 5.0, badge_w, 17.0, RULE_STRONG);
    c.draw_text(badge_x + 6.0, 9.0, data.console_profile, 0.58, INK_IVORY);

    // 2. Bay 1: Frame Pacing + Oscilloscope + 4-Cell Row
    let mut y = 35.0;
    let base_fps_s = data.base_fps.map_or_else(|| "--".into(), |v| format!("{v}"));
    let w_big = c.draw_text(pad, y, &base_fps_s, 1.55, INK_IVORY);
    let mut hx = pad + w_big + 5.0;
    if let Some(fg) = data.fg_fps {
        hx += c.draw_text(hx, y + 6.0, &format!("({fg})"), 0.86, SIG_SAGE) + 5.0;
    }
    c.draw_text(hx, y + 2.0, "FPS", 0.56, INK_MUTED);
    let ms_txt = data
        .frame_ms
        .map_or_else(|| "sampling".into(), |m| format!("{m:.1} ms / frame"));
    c.draw_text(hx, y + 12.0, &ms_txt, 0.58, INK_SEC);

    // Right side KPIs: 1% Low + Jitter
    let jit_s = data
        .jitter_ms
        .map_or_else(|| "n/a".into(), |j| format!("+-{j:.1}"));
    let one_s = data.one_low_fps.map_or_else(|| "n/a".into(), |v| format!("{v}"));
    c.draw_text_right(w - pad - 54.0, y + 1.0, "1% LOW", 0.50, INK_MUTED);
    c.draw_text_right(w - pad - 54.0, y + 11.0, &one_s, 0.68, INK_IVORY);
    c.draw_text_right(w - pad, y + 1.0, "JITTER", 0.50, INK_MUTED);
    c.draw_text_right(w - pad, y + 11.0, &jit_s, 0.68, INK_IVORY);

    // Oscilloscope Well (#0C0E10, 44px)
    y += 28.0;
    let scope_h = 44.0;
    c.fill_rect(pad, y, inner_w, scope_h, DECK_WELL);
    c.stroke_rect(pad, y, inner_w, scope_h, RULE);

    let max_sample = data
        .frame_times
        .iter()
        .copied()
        .fold(0.0f32, f32::max)
        .max(33.3);
    let cur_sample = data.frame_times.last().copied();
    let mut sorted = data.frame_times.clone();
    sorted.sort_by(f32::total_cmp);
    let median = sorted.get(sorted.len() / 2).copied().unwrap_or(16.67).max(1.0);

    // Dashed 16.67ms 60 FPS reference line
    let target_y = y + scope_h - (16.67 / max_sample) * (scope_h - 8.0) - 4.0;
    if target_y > y + 4.0 && target_y < y + scope_h - 4.0 {
        let mut dx = pad + 4.0;
        while dx < w - pad - 6.0 {
            c.hrule(dx, target_y, 3.0, [0x2C, 0x33, 0x3A]);
            dx += 7.0;
        }
    }

    // Continuous waveform + faint sage wash
    let count = data.frame_times.len();
    if count >= 2 {
        let start_x = pad + 2.0;
        let span_x = inner_w - 4.0;
        let pts: Vec<(f32, f32, f32)> = data
            .frame_times
            .iter()
            .enumerate()
            .map(|(i, &ms)| {
                let px = start_x + (i as f32 / (count - 1) as f32) * span_x;
                let frac = (ms / max_sample).clamp(0.0, 1.0);
                let py = y + scope_h - 4.0 - frac * (scope_h - 10.0);
                (px, py, ms)
            })
            .collect();

        // Translucent fill under waveform (exclusive right edge avoids overlap seams)
        let last_win = pts.len().saturating_sub(2);
        for (wi, pair) in pts.windows(2).enumerate() {
            let a = pair[0];
            let b = pair[1];
            let x_a = (a.0 * c.scale).round() as i32;
            let x_b = (b.0 * c.scale).round() as i32;
            let end_x = if wi == last_win { x_b + 1 } else { x_b };
            let y_bot = ((y + scope_h - 1.5) * c.scale).round() as i32;
            for px in x_a..end_x {
                let t = if x_b > x_a { (px - x_a) as f32 / (x_b - x_a) as f32 } else { 0.0 };
                let fy = (a.1 + (b.1 - a.1) * t) * c.scale;
                let y_top = fy.ceil() as i32;
                for py in y_top..y_bot {
                    c.blend_px(px, py, SIG_SAGE, 0.14);
                }
            }
        }

        // Waveform stroke
        for pair in pts.windows(2) {
            let ms = pair[0].2.max(pair[1].2);
            let seg_color = if ms > median * 2.0 {
                SIG_CRIMSON
            } else if ms > median * 1.4 {
                SIG_AMBER
            } else {
                SIG_SAGE
            };
            c.draw_line_aa(pair[0].0, pair[0].1, pair[1].0, pair[1].1, 1.35, seg_color);
        }
    }

    c.draw_text(pad + 5.0, y + 4.0, &format!("{max_sample:.0} ms"), 0.50, INK_FAINT);
    let cur_lbl = cur_sample.map_or_else(|| "n/a".into(), |v| format!("{v:.1} ms"));
    c.draw_text_right(w - pad - 5.0, y + 4.0, &cur_lbl, 0.50, INK_MUTED);

    // 4-cell percentile row
    y += scope_h + 6.0;
    c.hrule(pad, y, inner_w, RULE_SOFT);
    y += 5.0;
    let cell_w = inner_w / 4.0;
    let pct_items = [
        ("1%", data.one_low_fps.map_or_else(|| "n/a".into(), |v| format!("{v}")), INK_IVORY),
        ("0.1%", data.tenth_low_fps.map_or_else(|| "n/a".into(), |v| format!("{v}")), SIG_AMBER),
        ("P95", data.p95_fps.map_or_else(|| "n/a".into(), |v| format!("{v}")), INK_IVORY),
        ("MAX", data.longest_fps.map_or_else(|| "n/a".into(), |v| format!("{v}")), INK_MUTED),
    ];
    for (idx, (lbl, val, col)) in pct_items.iter().enumerate() {
        let cx = pad + idx as f32 * cell_w;
        if idx > 0 {
            c.fill_rect(cx - 4.0, y - 1.0, 1.0, 12.0, RULE_SOFT);
        }
        let lx = cx + if idx > 0 { 1.0 } else { 0.0 };
        c.draw_text(lx, y + 1.0, lbl, 0.50, INK_MUTED);
        c.draw_text_right(cx + cell_w - 6.0, y, val, 0.60, *col);
    }

    // Bay divider
    y += 16.0;
    c.hrule(0.0, y, w, RULE_SOFT);

    // 3. Bay 2: Silicon & Timing (Flat rows + 3-segment Pipeline Balance bar)
    y += 7.0;
    c.draw_text(pad, y + 1.0, "GPU", 0.54, INK_MUTED);
    c.draw_text(pad + 26.0, y, &clip_chars(&data.gpu_model, 32), 0.62, INK_IVORY);
    let gpu_pct_s = data.gpu_load_pct.map_or_else(|| "n/a".into(), |p| format!("{p}%"));
    let gpu_pct_col = if data.gpu_load_pct.is_some_and(|p| p >= 90) {
        SIG_AMBER
    } else if data.gpu_load_pct.is_some() {
        SIG_SAGE
    } else {
        INK_MUTED
    };
    c.draw_text_right(w - pad, y, &gpu_pct_s, 0.64, gpu_pct_col);

    y += 13.0;
    let gpu_rnd = data.gpu_render_ms.map_or_else(|| "n/a".into(), |m| format!("{m:.1}ms"));
    let gpu_tmp = data.gpu_temp_c.map_or_else(|| "n/a".into(), |t| format!("{t}C"));
    let gpu_pwr = data.gpu_power_w.map_or_else(|| "n/a".into(), |pw| format!("{pw:.0}W"));
    let gpu_clk = data.gpu_clock_mhz.map_or_else(|| "n/a".into(), |m| format!("{m}MHz"));
    draw_inline_kv_row(
        &mut c,
        pad,
        inner_w,
        y,
        [("RND", &gpu_rnd), ("TMP", &gpu_tmp), ("PWR", &gpu_pwr), ("CLK", &gpu_clk)],
    );

    y += 13.0;
    c.hrule(pad, y, inner_w, RULE_SOFT);
    y += 6.0;

    c.draw_text(pad, y + 1.0, "CPU", 0.54, INK_MUTED);
    c.draw_text(pad + 26.0, y, &clip_chars(&data.cpu_model, 32), 0.62, INK_IVORY);
    let cpu_pct_s = data.cpu_load_pct.map_or_else(|| "n/a".into(), |p| format!("{p}%"));
    let cpu_pct_col = if data.cpu_load_pct.is_some_and(|p| p >= 85) {
        SIG_AMBER
    } else if data.cpu_load_pct.is_some() {
        SIG_SAGE
    } else {
        INK_MUTED
    };
    c.draw_text_right(w - pad, y, &cpu_pct_s, 0.64, cpu_pct_col);

    y += 13.0;
    let cpu_thr = data.cpu_thread_ms.map_or_else(|| "n/a".into(), |m| format!("{m:.1}ms"));
    let cpu_clk = data.cpu_clock_mhz.map_or_else(|| "n/a".into(), |m| format!("{m}MHz"));
    draw_inline_kv_row(
        &mut c,
        pad,
        inner_w,
        y,
        [("THR", &cpu_thr), ("TMP", "n/a"), ("CLK", &cpu_clk), ("LAT", &data.cpu_latency)],
    );

    // Pipeline Balance strip
    y += 14.0;
    c.draw_text(pad, y, "PIPELINE BALANCE", 0.54, INK_MUTED);
    let balance_right = match (data.draws, data.copy_mb) {
        (Some(d), Some(mb)) => format!("{d} DRW / {mb:.0}M/F / {}", data.timing_note),
        (Some(d), None) => format!("{d} DRW / {}", data.timing_note),
        (None, Some(mb)) => format!("{mb:.0}M/F / {}", data.timing_note),
        (None, None) => data.timing_note.clone(),
    };
    c.draw_text_right(w - pad, y, &clip_chars(&balance_right, 34), 0.54, INK_SEC);
    y += 11.0;
    c.fill_rect(pad, y, inner_w, 3.0, TRACK_EMPTY);
    let gpu_w = inner_w * data.gpu_busy_frac.clamp(0.0, 1.0);
    let cpu_w = inner_w * data.cpu_lead_frac.clamp(0.0, 1.0 - data.gpu_busy_frac.clamp(0.0, 1.0));
    let wait_w = (inner_w - gpu_w - cpu_w).max(0.0) * data.wait_frac.clamp(0.0, 1.0);
    if gpu_w > 0.5 {
        c.fill_rect(pad, y, gpu_w, 3.0, SIG_ORANGE);
    }
    if cpu_w > 0.5 {
        c.fill_rect(pad + gpu_w, y, cpu_w, 3.0, SIG_STEEL);
    }
    if wait_w > 0.5 {
        c.fill_rect(pad + gpu_w + cpu_w, y, wait_w, 3.0, INK_FAINT);
    }

    y += 8.0;
    c.hrule(0.0, y, w, RULE_SOFT);

    // 4. Bay 3: Full 10-Pool VRAM Allocator (100% capacity rail + DXGI tick + 2-col 10 pools)
    y += 7.0;
    let gb = |b: u64| b as f64 / f64::from(1u32 << 30);
    let denom = data.vram_total.max(data.vram_budget).max(data.vram_used).max(1);
    let vram_hdr = format!("{:.1} / {:.1} / {:.1} GB", gb(data.vram_used), gb(data.vram_budget), gb(denom));
    let vram_col = if data.vram_used > data.vram_budget { SIG_CRIMSON } else { INK_IVORY };
    c.draw_text(pad, y, &vram_hdr, 0.62, vram_col);
    c.draw_text_right(w - pad, y + 1.0, "USED / BUDGET / TOTAL", 0.49, INK_MUTED);

    y += 13.0;
    c.fill_rect(pad, y, inner_w, 4.0, TRACK_EMPTY);
    let mut bx = pad;
    for pool in &data.pools {
        let seg_w = ((pool.bytes as f64 / denom as f64) * f64::from(inner_w)).clamp(0.0, f64::from(w - pad - bx)) as f32;
        if seg_w >= 1.0 {
            c.fill_rect(bx, y, seg_w, 4.0, pool.color);
            bx += seg_w;
        }
    }
    let tick_frac = (data.vram_budget as f64 / denom as f64).clamp(0.02, 0.995) as f32;
    let tick_x = pad + tick_frac * inner_w;
    c.fill_rect(tick_x, y - 2.0, 1.5, 8.0, INK_IVORY);

    y += 10.0;
    let col_gap = 10.0;
    let pool_w = (inner_w - col_gap) / 2.0;
    for (idx, pool) in data.pools.iter().take(10).enumerate() {
        let col_idx = idx % 2;
        let row_idx = idx / 2;
        let px = pad + col_idx as f32 * (pool_w + col_gap);
        let py = y + row_idx as f32 * 16.0;

        c.fill_rect(px, py + 2.5, 4.5, 4.5, pool.color);
        let size_s = fmt_bytes_short(pool.bytes);
        let max_name = (26usize).saturating_sub(size_s.len());
        c.draw_text(px + 7.5, py, &clip_chars(pool.name, max_name.max(12)), 0.50, INK_SEC);
        c.draw_text_right(px + pool_w, py, &size_s, 0.52, INK_IVORY);

        // Individual 2px track = 100% total VRAM
        c.fill_rect(px, py + 11.0, pool_w, 2.0, TRACK_EMPTY);
        let bar_w = ((pool.bytes as f64 / denom as f64) * f64::from(pool_w)).clamp(0.0, f64::from(pool_w)) as f32;
        if bar_w >= 1.0 {
            c.fill_rect(px, py + 11.0, bar_w, 2.0, pool.color);
        }
    }

    y += 5.0 * 16.0 + 3.0;
    c.hrule(pad, y, inner_w, RULE_SOFT);
    y += 5.0;
    let spill_s = format!("SHARED {:.1}/{:.1} GB", gb(data.shared_used), gb(data.shared_budget));
    let spill_col = if data.shared_used > data.shared_budget { SIG_CRIMSON } else { SIG_SAGE };
    c.draw_text(pad, y, &spill_s, 0.52, spill_col);
    c.draw_text_right(w - pad, y, "TRACK = 100% VRAM", 0.50, INK_FAINT);

    // 5. Bottom Active Render Pipeline Strip (#0C0E10 — FULL UNABBREVIATED LABELS)
    y += 14.0;
    c.fill_rect(0.0, y, w, total_h - y, DECK_WELL);
    c.hrule(0.0, y, w, RULE);
    y += 7.0;

    let rows = [
        ("Resolution", data.pipe_res.as_str(), INK_IVORY),
        ("Upscaler", data.pipe_upscaler.as_str(), SIG_SAGE),
        ("Ray Tracing", data.pipe_rt.as_str(), if data.pipe_rt.contains("Off") { INK_MUTED } else { SIG_SAGE }),
        ("Frame Generation", data.pipe_fg.as_str(), if data.pipe_fg == "Off" { INK_MUTED } else { SIG_SAGE }),
        ("Latency", data.pipe_latency.as_str(), INK_SEC),
    ];
    for (idx, (k, v, vcol)) in rows.iter().enumerate() {
        let ry = y + idx as f32 * 14.5;
        c.draw_text(pad, ry, k, 0.54, INK_MUTED);
        c.draw_text_right(w - pad, ry, &clip_chars(v, 36), 0.54, *vcol);
    }

    // Card outer 1px border (#353B43)
    c.stroke_rect(0.0, 0.0, w, total_h, RULE_STRONG);
    c.into_picture()
}

fn draw_inline_kv_row(
    c: &mut Canvas,
    pad: f32,
    inner_w: f32,
    y: f32,
    items: [(&str, &str); 4],
) {
    let slot_w = inner_w / 4.0;
    for (idx, (k, v)) in items.iter().enumerate() {
        let x = pad + idx as f32 * slot_w;
        let kw = c.draw_text(x, y + 0.5, k, 0.49, INK_FAINT);
        let col = if *v == "n/a" { INK_FAINT } else { INK_SEC };
        c.draw_text(x + kw + 3.0, y, v, 0.54, col);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_deck(simple: bool) -> DeckData {
        DeckData {
            simple_mode: simple,
            console_profile: "SERIES S",
            base_fps: Some(50),
            fg_fps: Some(100),
            frame_ms: Some(20.0),
            avg_fps: Some(50),
            avg_fg_fps: Some(100),
            latency_simple: "24.6ms".into(),
            one_low_fps: Some(42),
            tenth_low_fps: Some(34),
            p95_fps: Some(46),
            longest_fps: Some(28),
            jitter_ms: Some(0.8),
            frame_times: vec![19.8, 20.1, 19.6, 20.4, 29.2, 20.0, 19.7, 20.2],
            gpu_model: "RTX 3060".into(),
            gpu_load_pct: Some(96),
            gpu_render_ms: Some(18.4),
            gpu_temp_c: Some(68),
            gpu_power_w: Some(164.0),
            gpu_clock_mhz: Some(1890),
            cpu_model: "Core i5-12400F".into(),
            cpu_load_pct: Some(48),
            cpu_thread_ms: Some(14.2),
            cpu_clock_mhz: Some(4120),
            cpu_latency: "24.6ms".into(),
            draws: Some(5980),
            copy_mb: Some(27.0),
            timing_note: "GPU Bound".into(),
            gpu_busy_frac: 0.72,
            cpu_lead_frac: 0.16,
            wait_frac: 0.12,
            vram_used: 9_700_000_000,
            vram_budget: 11_200_000_000,
            vram_total: 12_000_000_000,
            shared_used: 400_000_000,
            shared_budget: 15_200_000_000,
            pools: vec![
                VramPoolEntry { name: "streamed textures", bytes: 3_400_000_000, color: POOL_STREAMED },
                VramPoolEntry { name: "texture objects", bytes: 1_500_000_000, color: POOL_TEXOBJ },
                VramPoolEntry { name: "named by no pool", bytes: 1_400_000_000, color: POOL_NOPOOL },
                VramPoolEntry { name: "heaps' free space", bytes: 1_008_000_000, color: POOL_FREE },
                VramPoolEntry { name: "title memory copies", bytes: 755_000_000, color: POOL_TITLECOPY },
                VramPoolEntry { name: "geometry pieces", bytes: 690_000_000, color: POOL_GEOM },
                VramPoolEntry { name: "fed graphics heap", bytes: 512_000_000, color: POOL_FED },
                VramPoolEntry { name: "ray tracing", bytes: 366_000_000, color: POOL_RT },
                VramPoolEntry { name: "bind scratch, tables", bytes: 210_000_000, color: POOL_BIND },
                VramPoolEntry { name: "frame generation", bytes: 56_000_000, color: POOL_FG },
            ],
            pipe_res: "1493x839 -> 2560x1440".into(),
            pipe_upscaler: "NVIDIA DLSS 4 / Preset K (Balanced)".into(),
            pipe_rt: "DXR 1.1 / Hybrid".into(),
            pipe_fg: "DLSS-G 2x (MFG Unlocker)".into(),
            pipe_latency: "NVIDIA Reflex On + Boost".into(),
        }
    }

    #[test]
    fn simple_and_full_decks_rasterize_clean_dimensions_and_split_n() {
        let simple = raster_deck(&sample_deck(true), 1.0);
        assert_eq!(simple.pixels.len(), (simple.width * simple.height) as usize);
        assert_eq!(simple.height, SIMPLE_LOGICAL_H);
        assert!(simple.pixels.iter().any(|&p| p == SIG_ORANGE));

        let full = raster_deck(&sample_deck(false), 1.0);
        assert_eq!(full.width, FULL_LOGICAL_W);
        assert_eq!(full.pixels.len(), (full.width * full.height) as usize);
        assert!(full.pixels.iter().any(|&p| p == SIG_ORANGE));
        assert!(full.pixels.iter().any(|&p| p == POOL_STREAMED));
        assert!(full.pixels.iter().any(|&p| p == DECK_HEADER));
    }

    #[test]
    fn missing_sensors_rasterize_without_panics() {
        let mut d = sample_deck(false);
        d.base_fps = None;
        d.fg_fps = None;
        d.frame_ms = None;
        d.gpu_load_pct = None;
        d.gpu_temp_c = None;
        d.gpu_power_w = None;
        d.gpu_clock_mhz = None;
        d.cpu_clock_mhz = None;
        d.frame_times.clear();
        let pic = raster_deck(&d, 0.85);
        assert!(pic.width > 100 && pic.height > 100);
    }

    #[test]
    fn optional_dump_f9_deck_preview_ppm_if_requested() {
        let Ok(out_dir) = std::env::var("NYXIE_DUMP_PPM_DIR") else { return };
        for (name, simple) in [("f9_simple.ppm", true), ("f9_full.ppm", false)] {
            let pic = raster_deck(&sample_deck(simple), 2.0);
            let mut bytes = format!("P6\n{} {}\n255\n", pic.width, pic.height).into_bytes();
            for px in &pic.pixels {
                bytes.extend_from_slice(px);
            }
            let _ = std::fs::write(std::path::Path::new(&out_dir).join(name), bytes);
        }
    }
}
