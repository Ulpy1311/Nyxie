//! Lightweight Release-build image and streaming telemetry (`LARP_IMAGE_TELEMETRY`).
//!
//! Tracks mip-upgrade completion latency, mip cache hit rate, null descriptor
//! counts, and dropped `ExecuteIndirect` calls per summary interval without
//! requiring the `diagnostics` feature or changing `LARP_LOG=info`.

use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Mutex, OnceLock};

const MAX_SAMPLES: usize = 2048;
const MAX_MIP0_SAMPLES: usize = 1024;

#[derive(Default)]
struct MipWindow {
    total_changes: u64,
    total_mip0: u64,
    all_us: Vec<u32>,
    all_cursor: usize,
    mip0_us: Vec<u32>,
    mip0_cursor: usize,
}

impl MipWindow {
    fn push(&mut self, elapsed_us: u64, is_mip0: bool) {
        let sample = u32::try_from(elapsed_us).unwrap_or(u32::MAX);
        self.total_changes += 1;
        if self.all_us.len() < MAX_SAMPLES {
            self.all_us.push(sample);
        } else {
            let idx = self.all_cursor % MAX_SAMPLES;
            self.all_us[idx] = sample;
            self.all_cursor += 1;
        }
        if is_mip0 {
            self.total_mip0 += 1;
            if self.mip0_us.len() < MAX_MIP0_SAMPLES {
                self.mip0_us.push(sample);
            } else {
                let idx = self.mip0_cursor % MAX_MIP0_SAMPLES;
                self.mip0_us[idx] = sample;
                self.mip0_cursor += 1;
            }
        }
    }

    fn take(&mut self) -> MipStats {
        let stats = MipStats {
            total_changes: self.total_changes,
            total_mip0: self.total_mip0,
            median_ms: percentile_ms(&mut self.all_us, 50),
            p95_ms: percentile_ms(&mut self.all_us, 95),
            mip0_p95_ms: percentile_ms(&mut self.mip0_us, 95),
        };
        self.total_changes = 0;
        self.total_mip0 = 0;
        self.all_us.clear();
        self.all_cursor = 0;
        self.mip0_us.clear();
        self.mip0_cursor = 0;
        stats
    }
}

struct MipStats {
    total_changes: u64,
    total_mip0: u64,
    median_ms: f64,
    p95_ms: f64,
    mip0_p95_ms: f64,
}

fn percentile_ms(samples: &mut [u32], pct: usize) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_unstable();
    let idx = ((samples.len() - 1) * pct) / 100;
    let ms = f64::from(samples[idx]) / 1000.0;
    (ms * 100.0).round() / 100.0
}

static ENABLED: OnceLock<bool> = OnceLock::new();
static MIPS_WINDOW: Mutex<MipWindow> = Mutex::new(MipWindow {
    total_changes: 0,
    total_mip0: 0,
    all_us: Vec::new(),
    all_cursor: 0,
    mip0_us: Vec::new(),
    mip0_cursor: 0,
});
static MIPS_CACHE_HITS: AtomicU64 = AtomicU64::new(0);
static NULL_BUFFER_VIEWS: AtomicU64 = AtomicU64::new(0);
static NULL_TEXTURE_VIEWS: AtomicU64 = AtomicU64::new(0);

/// Whether lightweight image and streaming telemetry is enabled (default: on).
pub(crate) fn enabled() -> bool {
    *ENABLED.get_or_init(|| match std::env::var("LARP_IMAGE_TELEMETRY") {
        Ok(val) => !matches!(
            val.trim().to_ascii_lowercase().as_str(),
            "0" | "off" | "false" | "no"
        ),
        Err(_) => true,
    })
}

pub(crate) fn record_mip_change(elapsed_us: u64, is_mip0: bool) {
    if !enabled() {
        return;
    }
    MIPS_WINDOW
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .push(elapsed_us, is_mip0);
}

pub(crate) fn record_mip_cache_hit() {
    if enabled() {
        MIPS_CACHE_HITS.fetch_add(1, Relaxed);
    }
}

pub(crate) fn record_null_buffer() {
    if enabled() {
        NULL_BUFFER_VIEWS.fetch_add(1, Relaxed);
    }
}

pub(crate) fn record_null_texture() {
    if enabled() {
        NULL_TEXTURE_VIEWS.fetch_add(1, Relaxed);
    }
}

/// Emits the periodic summary line at `INFO` alongside `card memory summary`.
pub(crate) fn log_summary(indirect_drops: u64) {
    if !enabled() {
        return;
    }
    let stats = MIPS_WINDOW
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take();
    let mip_cache_hits = MIPS_CACHE_HITS.swap(0, Relaxed);
    let null_buffer_views = NULL_BUFFER_VIEWS.swap(0, Relaxed);
    let null_texture_views = NULL_TEXTURE_VIEWS.swap(0, Relaxed);
    tracing::info!(
        mip_changes = stats.total_changes,
        mip_median_ms = stats.median_ms,
        mip_p95_ms = stats.p95_ms,
        mip0_upgrades = stats.total_mip0,
        mip0_p95_ms = stats.mip0_p95_ms,
        mip_cache_hits,
        null_buffer_views,
        null_texture_views,
        indirect_drops,
        "image telemetry"
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hash_normalized_source(hash: &mut blake3::Hasher, source: &str) {
        let bytes = source.as_bytes();
        let mut norm = Vec::with_capacity(bytes.len());
        let mut i = 0;
        let mut in_str = false;
        let mut in_char = false;
        let mut block_depth = 0usize;
        let mut last_ws = true;
        while i < bytes.len() {
            let b = bytes[i];
            if block_depth > 0 {
                if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
                    block_depth += 1;
                    i += 2;
                } else if b == b'*' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
                    block_depth -= 1;
                    i += 2;
                    if block_depth == 0 && !last_ws {
                        norm.push(b' ');
                        last_ws = true;
                    }
                } else {
                    i += 1;
                }
                continue;
            }
            if in_str {
                norm.push(b);
                if b == b'\\' && i + 1 < bytes.len() {
                    norm.push(bytes[i + 1]);
                    i += 2;
                    continue;
                }
                if b == b'"' {
                    in_str = false;
                }
                last_ws = false;
                i += 1;
                continue;
            }
            if in_char {
                norm.push(b);
                if b == b'\\' && i + 1 < bytes.len() {
                    norm.push(bytes[i + 1]);
                    i += 2;
                    continue;
                }
                if b == b'\'' {
                    in_char = false;
                }
                last_ws = false;
                i += 1;
                continue;
            }
            if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
                i += 2;
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1;
                }
                continue;
            }
            if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
                block_depth = 1;
                i += 2;
                continue;
            }
            if b.is_ascii_whitespace() {
                if !last_ws {
                    norm.push(b' ');
                    last_ws = true;
                }
                i += 1;
                continue;
            }
            if b == b'"' {
                in_str = true;
            } else if b == b'\'' && i + 2 < bytes.len() && (bytes[i + 1] == b'\\' || bytes[i + 2] == b'\'') {
                in_char = true;
            }
            norm.push(b);
            last_ws = false;
            i += 1;
        }
        while norm.last() == Some(&b' ') {
            norm.pop();
        }
        hash.update(&(norm.len() as u64).to_le_bytes());
        hash.update(&norm);
    }

    pub(crate) fn shader_sources_digest() -> String {
        let mut hash = blake3::Hasher::new();
        for source in larp_shader::sources()
            .iter()
            .copied()
            .chain([include_str!("shader_cache.rs")])
        {
            hash_normalized_source(&mut hash, source);
        }
        hash.finalize().to_hex().to_string()
    }

    #[test]
    fn mip_window_percentiles_and_wrap_around_work() {
        assert_eq!(percentile_ms(&mut [], 50), 0.0);
        let mut sample = vec![10_000, 1_000, 3_000, 2_000, 5_000];
        assert_eq!(percentile_ms(&mut sample, 50), 3.0);
        assert_eq!(percentile_ms(&mut sample, 95), 5.0);

        let mut w = MipWindow::default();
        for i in 0..2500u64 {
            w.push(1000 + i, i % 10 == 0);
        }
        let stats = w.take();
        assert_eq!(stats.total_changes, 2500);
        assert_eq!(stats.total_mip0, 250);
        assert!(stats.p95_ms >= stats.median_ms && stats.median_ms > 0.0);
        assert_eq!(w.take().total_changes, 0);
    }

    #[test]
    fn shader_cache_sources_match_v502_freeze() {
        const V502_DIGEST: &str = "8d3249cb851b48381d0795d9902dd767ef696017bf62a71c05af33c99e0d6395";
        assert_eq!(shader_sources_digest(), V502_DIGEST);
    }
}
