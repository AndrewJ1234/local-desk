//! Stock prices from Yahoo Finance (spec 2026-11-08 step 5 part 2). Privacy-critical: one of two
//! files allowed to make network requests. Each request is one fixed URL plus one validated ticker
//! symbol; no cookies, no account, nothing else about the owner. Yahoo's feed is unofficial — it is
//! the prototype source; a Finnhub source replaces this module later (owner decision 2026-11-08).
use std::time::Duration;

const BASE: &str = "https://query1.finance.yahoo.com/v8/finance/chart/";
/// Yahoo answers for days with a lot of history; one quote is a few KB.
const MAX_BODY: u64 = 1 << 20;

/// `^[A-Z][A-Z0-9.-]{0,9}$` — the only text that ever goes into a request.
pub fn valid_ticker(t: &str) -> bool {
    let b = t.as_bytes();
    !b.is_empty()
        && b.len() <= 10
        && b[0].is_ascii_uppercase()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == b'.' || *c == b'-')
}

pub fn quote_url(ticker: &str) -> Option<String> {
    valid_ticker(ticker).then(|| format!("{BASE}{ticker}?range=1d&interval=1d"))
}

/// `chart.result[0].meta.regularMarketPrice` in cents.
pub fn parse_chart(body: &str) -> Option<i64> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let price = v["chart"]["result"][0]["meta"]["regularMarketPrice"].as_f64()?;
    (price.is_finite() && price > 0.0).then(|| (price * 100.0).round() as i64)
}

/// Blocking; call off the main thread.
pub fn fetch_cents(ticker: &str) -> Result<i64, String> {
    let url = quote_url(ticker).ok_or_else(|| format!("not a ticker: {ticker:?}"))?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0) // the host stays exactly query1.finance.yahoo.com
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent("big-app")
        .build()
        .into();
    let body = agent
        .get(&url)
        .call()
        .map_err(|e| format!("{ticker}: {e}"))?
        .into_body()
        .into_with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| format!("{ticker}: {e}"))?;
    parse_chart(&body).ok_or_else(|| format!("{ticker}: no price in the answer"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_tickers_go_into_the_url() {
        for ok in ["AAPL", "BRK-B", "BRK.B", "V", "F", "QQQ"] {
            assert!(valid_ticker(ok), "{ok}");
        }
        for bad in [
            "",
            "aapl",
            "AAPL?x=1",
            "AAPL/../x",
            "A B",
            "TOOLONGTICKER",
            "1AB",
            "ÅPL",
            "AAPL#",
        ] {
            assert!(!valid_ticker(bad), "{bad}");
            assert_eq!(quote_url(bad), None);
        }
        assert_eq!(
            quote_url("AAPL").unwrap(),
            "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d&interval=1d"
        );
    }

    #[test]
    fn reads_the_price_or_nothing() {
        let body = r#"{"chart":{"result":[{"meta":{"currency":"USD","symbol":"AAPL","regularMarketPrice":229.87}}],"error":null}}"#;
        assert_eq!(parse_chart(body), Some(22987));
        assert_eq!(
            parse_chart(r#"{"chart":{"result":null,"error":{"code":"Not Found"}}}"#),
            None
        );
        assert_eq!(parse_chart("<html>rate limited</html>"), None);
        assert_eq!(
            parse_chart(r#"{"chart":{"result":[{"meta":{"regularMarketPrice":0}}]}}"#),
            None
        );
    }
}
