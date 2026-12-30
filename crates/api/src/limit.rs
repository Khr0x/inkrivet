//! Holds back whoever repeats an operation nonstop. Lives in memory: a restart clears it.

use std::hash::{BuildHasher, RandomState};
use std::net::IpAddr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::HeaderMap;

/// Attempts per key. The size is fixed, so making up keys does not use memory, and the
/// hash is random, so they cannot be used to collide with someone else's on purpose.
pub struct Limiter {
    max: u32,
    window: Duration,
    hasher: RandomState,
    slots: Mutex<Vec<Option<(Instant, u32)>>>,
}

impl Limiter {
    pub fn new(max: u32, window: Duration) -> Self {
        Self {
            max,
            window,
            hasher: RandomState::new(),
            slots: Mutex::new(vec![None; 4096]),
        }
    }

    fn slot(&self, key: &str, change: impl FnOnce(&mut Option<(Instant, u32)>)) {
        let mut slots = self.slots.lock().expect("nobody panics while holding it");
        let index = self.hasher.hash_one(key) as usize % slots.len();
        change(&mut slots[index]);
    }

    /// Counts the attempt before checking it: otherwise, sending them all at once would get
    /// around the limit. Returns how long is left if they ran out.
    pub fn begin(&self, key: &str, now: Instant) -> Result<(), Duration> {
        let mut result = Ok(());
        self.slot(key, |slot| {
            let (start, count) = match *slot {
                Some((start, count)) if now.duration_since(start) < self.window => (start, count),
                _ => (now, 0),
            };
            if count < self.max {
                *slot = Some((start, count + 1));
            } else {
                result = Err(self.window - now.duration_since(start));
            }
        });
        result
    }

    pub fn reset(&self, key: &str) {
        self.slot(key, |slot| *slot = None);
    }
}

/// Who it comes from, to count what they try. It is the last address in
/// `X-Forwarded-For`: our proxy adds it, and the visitor may have made up the earlier
/// ones. It is not stored.
pub fn visitor(headers: &HeaderMap) -> String {
    let last = headers.get_all("x-forwarded-for").iter().next_back();
    let last = last.and_then(|value| value.to_str().ok()?.rsplit(',').next());
    match last.and_then(|address| address.trim().parse().ok()) {
        // Each IPv6 connection gets a whole /64.
        Some(IpAddr::V6(address)) => format!("{:?}", &address.segments()[..4]),
        Some(IpAddr::V4(address)) => address.to_string(),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_visitor_is_the_address_our_proxy_saw() {
        let from = |value: &str| {
            let mut headers = HeaderMap::new();
            headers.insert("x-forwarded-for", value.parse().unwrap());
            visitor(&headers)
        };
        assert_eq!(from("1.1.1.1, 203.0.113.7"), "203.0.113.7");
        assert_eq!(from("2001:db8:1:2:3::1"), from("2001:db8:1:2:ffff::9"));
        assert_ne!(from("2001:db8:1:2::1"), from("2001:db8:1:3::1"));
        assert_eq!(from("unknown"), "");
    }

    #[test]
    fn attempts_are_limited_per_key_and_window() {
        const WINDOW: Duration = Duration::from_secs(300);
        let limiter = Limiter::new(10, WINDOW);
        let now = Instant::now();
        for _ in 0..10 {
            assert_eq!(limiter.begin("ana@x", now), Ok(()));
        }
        let later = now + Duration::from_secs(60);
        assert_eq!(
            limiter.begin("ana@x", later),
            Err(WINDOW - Duration::from_secs(60))
        );
        assert_eq!(limiter.begin("ana@x", now + WINDOW), Ok(()));
        limiter.reset("ana@x");
        for _ in 0..10 {
            assert_eq!(limiter.begin("ana@x", now), Ok(()));
        }
    }
}
