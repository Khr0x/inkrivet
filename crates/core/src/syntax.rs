//! Text formats that must match those of the TypeScript SDK.

const MAX_LINK: usize = 2000;

/// First segment reserved by the product. `/_cms`, `/_astro`, `/robots.txt` and
/// `/sitemap.xml` are already excluded because a segment does not allow `_` or `.`.
const RESERVED_ROOTS: [&str; 3] = ["admin", "api", "internal"];

/// `[a-z0-9-]+`
pub fn is_slug(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `es` or `pt-br`: it starts the addresses in that language.
pub fn is_language(value: &str) -> bool {
    let mut parts = value.split('-');
    let main = parts.next().unwrap_or_default();
    (2..=3).contains(&main.len())
        && main.bytes().all(|b| b.is_ascii_lowercase())
        && parts.all(|part| (2..=8).contains(&part.len()) && is_slug(part))
}

/// `/` or `[a-z0-9-]+` segments without a trailing slash.
pub fn is_path(value: &str) -> bool {
    match value.strip_prefix('/') {
        Some("") => true,
        Some(rest) => rest.split('/').all(is_slug),
        None => false,
    }
}

pub fn is_reserved(path: &str) -> bool {
    path.split('/')
        .nth(1)
        .is_some_and(|root| RESERVED_ROOTS.contains(&root))
}

/// Internal path (`/tastings`) or an anchor on the same page (`#coffees`).
pub fn is_internal_link(href: &str) -> bool {
    is_path(href) || href.strip_prefix('#').is_some_and(is_slug)
}

/// Web address, email or phone, in ASCII and without anything that could close an attribute.
pub fn is_external_link(href: &str) -> bool {
    if let Some(phone) = href.strip_prefix("tel:") {
        let digits = phone.strip_prefix('+').unwrap_or(phone);
        return (3..=15).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit());
    }
    let rest = ["https://", "http://", "mailto:"]
        .into_iter()
        .find_map(|scheme| href.strip_prefix(scheme));
    href.len() <= MAX_LINK
        && rest.is_some_and(|rest| {
            !rest.is_empty()
                && rest
                    .bytes()
                    .all(|b| b.is_ascii_graphic() && !b"\"<>".contains(&b))
        })
}

/// `https://www.youtube.com/watch?v=<11>[&t=<second>]` or
/// `https://vimeo.com/<number>[/<code>][#t=<second>s]`: the panel turns any other address of the
/// same video into this one.
/// `2026-03-31`, if it is on the calendar.
pub fn is_date(value: &str) -> bool {
    let digits = value.bytes().enumerate().all(|(i, byte)| {
        matches!(i, 4 | 7) == (byte == b'-') && (byte == b'-' || byte.is_ascii_digit())
    });
    if value.len() != 10 || !digits {
        return false;
    }
    let part = |range: std::ops::Range<usize>| value[range].parse::<u32>().unwrap_or(0);
    let (year, month, day) = (part(0..4), part(5..7), part(8..10));
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => 0,
    };
    (1..=days).contains(&day)
}

pub fn is_video(url: &str) -> bool {
    let is_second = |second: &str| {
        (1..=5).contains(&second.len())
            && !second.starts_with('0')
            && second.bytes().all(|b| b.is_ascii_digit())
    };
    if let Some(rest) = url.strip_prefix("https://www.youtube.com/watch?v=") {
        let (id, starts) = match rest.split_once("&t=") {
            Some((id, second)) => (id, is_second(second)),
            None => (rest, true),
        };
        return starts && id.len() == 11 && is_id(id, "");
    }
    let Some(rest) = url.strip_prefix("https://vimeo.com/") else {
        return false;
    };
    let rest = match rest.split_once("#t=") {
        Some((rest, start)) if start.strip_suffix('s').is_some_and(is_second) => rest,
        Some(_) => return false,
        None => rest,
    };
    let (number, code) = match rest.split_once('/') {
        Some((number, code)) => (number, Some(code)),
        None => (rest, None),
    };
    (1..=12).contains(&number.len())
        && number.bytes().all(|b| b.is_ascii_digit())
        && code.is_none_or(|code| {
            (1..=20).contains(&code.len())
                && code.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        })
}

/// `<prefix>[a-zA-Z0-9_-]+`
pub fn is_id(value: &str, prefix: &str) -> bool {
    value.strip_prefix(prefix).is_some_and(|rest| {
        !rest.is_empty()
            && rest
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}

/// Whether it exists can only be known by writing to it.
pub fn is_email(value: &str) -> bool {
    value.len() <= 254
        && !value.contains(|c: char| c.is_whitespace() || c.is_control())
        && value
            .split_once('@')
            .is_some_and(|(user, host)| !user.is_empty() && !host.is_empty() && !host.contains('@'))
}

/// 7 to 15 digits, with the signs people usually put between them.
pub fn is_phone(value: &str) -> bool {
    let digits = value.bytes().filter(u8::is_ascii_digit).count();
    (7..=15).contains(&digits)
        && value.len() <= 40
        && value
            .chars()
            .all(|c| c.is_ascii_digit() || " +-().".contains(c))
}

/// `String.prototype.trim`: unlike `str::trim`, it removes U+FEFF and keeps U+0085.
pub fn js_trim(value: &str) -> &str {
    value.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths() {
        for ok in ["/", "/tastings", "/offers/summer-2026"] {
            assert!(is_path(ok), "{ok}");
        }
        for bad in [
            "",
            "tastings",
            "/tastings/",
            "//",
            "/a//b",
            "/../etc",
            "/Tastings",
            "/a%2fb",
            "/_cms",
            "/robots.txt",
            "/a b",
            "/tastings\n",
        ] {
            assert!(!is_path(bad), "{bad:?}");
        }
    }

    #[test]
    fn reserved_roots_match_whole_segments() {
        assert!(is_reserved("/admin"));
        assert!(is_reserved("/internal/v1"));
        assert!(!is_reserved("/"));
        assert!(!is_reserved("/administration"));
        assert!(!is_reserved("/tastings/admin"));
    }

    #[test]
    fn languages() {
        for ok in ["es", "pt-br", "zh-hant", "gsw"] {
            assert!(is_language(ok), "{ok}");
        }
        for bad in ["", "e", "ES", "es-", "pt-BR", "english", "e1", "es/x"] {
            assert!(!is_language(bad), "{bad}");
        }
    }

    #[test]
    fn links_only_lead_to_pages_mail_and_phones() {
        for ok in [
            "https://example.com/a?b=1&c#d",
            "http://a",
            "mailto:hello@loma.example",
            "tel:+525512345678",
            "tel:911",
        ] {
            assert!(is_external_link(ok), "{ok}");
        }
        for bad in [
            "https://",
            "javascript:alert(1)",
            "data:text/html,x",
            "HTTPS://example.com",
            "//example.com",
            "https://a b",
            "https://a\"b",
            "https://a<b",
            "https://ñ.example",
            "tel:",
            "tel:+",
            "tel:55 1234 5678",
            "tel:1234567890123456",
            "TEL:911",
        ] {
            assert!(!is_external_link(bad), "{bad}");
        }
        assert!(!is_external_link(&format!("https://{}", "a".repeat(2000))));
    }

    #[test]
    fn ids() {
        assert!(is_id("pg_home", "pg_"));
        assert!(!is_id("pg_", "pg_"));
        assert!(!is_id("blk_home", "pg_"));
        assert!(!is_id("pg_ñ", "pg_"));
    }

    #[test]
    fn trim_matches_javascript() {
        assert_eq!(js_trim("\u{feff}\u{a0} hello \n"), "hello");
        assert_eq!(js_trim("\u{85}hello"), "\u{85}hello");
    }
}
