use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub type ClockFn = Arc<dyn Fn() -> i64 + Send + Sync>;

pub fn system_now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Sliding-window rate limiter safe for concurrent use.
pub struct SlidingWindowRateLimiter {
    max: usize,
    window_ms: i64,
    now: ClockFn,
    hits: Mutex<HashMap<String, Vec<i64>>>,
}

impl SlidingWindowRateLimiter {
    pub fn new(max: usize, window_ms: i64, now: Option<ClockFn>) -> Self {
        Self {
            max,
            window_ms,
            now: now.unwrap_or_else(|| Arc::new(system_now_ms)),
            hits: Mutex::new(HashMap::new()),
        }
    }

    pub fn allow(&self, key: &str) -> bool {
        let mut hits = match self.hits.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        let t = (self.now)();
        let entry = hits.entry(key.to_string()).or_default();
        entry.retain(|&x| t - x < self.window_ms);
        if entry.len() >= self.max {
            return false;
        }
        entry.push(t);

        if hits.len() > 10_000 {
            hits.retain(|_, v| v.iter().any(|&x| t - x < self.window_ms));
        }
        true
    }
}
