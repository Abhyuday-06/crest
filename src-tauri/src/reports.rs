//! Explicit read-only queries for the bar. No raw provider response is sent to
//! JavaScript. Money stays in integer minor units, separated by currency.
use crate::cloud::{http, request};
use reqwest::Url;
use serde_json::{json, Value};
use std::collections::HashSet;

fn amount(value: &Value) -> Result<i64, String> {
    value
        .as_i64()
        .or_else(|| value.as_str()?.parse().ok())
        .ok_or_else(|| "amount".into())
}
fn text<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    v[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "response".into())
}
fn stamp(v: &Value) -> Result<i64, String> {
    Ok(text(v, "created_at")?
        .parse::<jiff::Timestamp>()
        .map_err(|_| "date")?
        .as_second())
}
// Return no row for unrelated transactions. Fail the report for missing money.
fn sale(source: &str, raw: &Value) -> Result<Option<Value>, String> {
    let v = if source == "lemon" {
        &raw["attributes"]
    } else {
        raw
    };
    let at = if source == "stripe" {
        amount(&v["created"])?
    } else {
        stamp(v)?
    };
    let net = match source {
        "stripe" => match text(v, "type")? {
            "payment"
            | "charge"
            | "refund"
            | "payment_refund"
            | "payment_failure_refund"
            | "refund_failure" => amount(&v["amount"])?,
            _ => return Ok(None),
        },
        "polar" => {
            if v["paid"] != true
                && !matches!(
                    v["status"].as_str(),
                    Some("refunded" | "partially_refunded")
                )
            {
                return Ok(None);
            }
            amount(&v["total_amount"])?
                .checked_sub(amount(&v["refunded_amount"])?)
                .and_then(|n| n.checked_sub(amount(&v["refunded_tax_amount"]).ok()?))
                .ok_or("amount")?
        }
        "lemon" => {
            if !matches!(text(v, "status")?, "paid" | "refunded" | "partial_refund")
                || v["test_mode"] == true
            {
                return Ok(None);
            }
            amount(&v["total"])?
                .checked_sub(amount(&v["refunded_amount"])?)
                .ok_or("amount")?
        }
        "paddle" => amount(&v["details"]["adjusted_totals"]["grand_total"])?,
        "dodo" => amount(&v["total_amount"])?,
        "dodo-refunds" => amount(&v["amount"])?.checked_neg().ok_or("amount")?,
        _ => return Err("provider".into()),
    };
    let currency = text(
        v,
        if source == "paddle" {
            "currency_code"
        } else {
            "currency"
        },
    )?;
    if currency.len() != 3 || !currency.bytes().all(|b| b.is_ascii_alphabetic()) {
        return Err("currency".into());
    }
    Ok(Some(
        json!({"currency":currency.to_ascii_uppercase(),"at":at,"amount":net.to_string()}),
    ))
}
async fn sales(source: &str, key: &str, since: i64) -> Result<Vec<Value>, String> {
    let client = http()?;
    let start = jiff::Timestamp::from_second(since)
        .map_err(|_| "date")?
        .to_string();
    let mut seen = HashSet::new();
    let mut rows = Vec::new();
    let mut cursor = String::new();
    for page in 1..=20 {
        let (base, array, id) = match source {
            "polar" => ("https://api.polar.sh/v1/orders/", "items", "id"),
            "stripe" => (
                "https://api.stripe.com/v1/balance_transactions",
                "data",
                "id",
            ),
            "lemon" => ("https://api.lemonsqueezy.com/v1/orders", "data", "id"),
            "paddle" => ("https://api.paddle.com/transactions", "data", "id"),
            "dodo" => (
                "https://live.dodopayments.com/payments",
                "items",
                "payment_id",
            ),
            "dodo-refunds" => (
                "https://live.dodopayments.com/refunds",
                "items",
                "refund_id",
            ),
            _ => return Err("provider".into()),
        };
        let mut url = Url::parse(base).unwrap();
        {
            let mut q = url.query_pairs_mut();
            match source {
                "stripe" => {
                    q.append_pair("limit", "100")
                        .append_pair("created[gte]", &since.to_string());
                    if page > 1 {
                        q.append_pair("starting_after", &cursor);
                    }
                }
                "polar" => {
                    q.append_pair("limit", "50")
                        .append_pair("sorting", "-created_at")
                        .append_pair("page", &page.to_string());
                }
                "lemon" => {
                    q.append_pair("page[size]", "50")
                        .append_pair("page[number]", &page.to_string());
                }
                "paddle" => {
                    q.append_pair("status", "completed")
                        .append_pair("created_at[GTE]", &start)
                        .append_pair("per_page", "30");
                    if page > 1 {
                        q.append_pair("after", &cursor);
                    }
                }
                _ => {
                    q.append_pair("status", "succeeded")
                        .append_pair("created_at_gte", &start)
                        .append_pair("page_size", "50")
                        .append_pair("page_number", &(page - 1).to_string());
                }
            }
        }
        let mut req = client.get(url).bearer_auth(key);
        if source == "lemon" {
            req = req.header("Accept", "application/vnd.api+json")
        }
        let data = request(req).await?;
        let list = data[array].as_array().ok_or("response")?;
        let mut older = false;
        for v in list {
            cursor = text(v, id)?.into();
            if !seen.insert(cursor.clone()) {
                return Err("pagination".into());
            }
            if matches!(source, "lemon" | "polar")
                && stamp(if source == "lemon" {
                    &v["attributes"]
                } else {
                    v
                })? < since
            {
                older = true;
                continue;
            }
            if let Some(entry) = sale(source, v)? {
                if entry["at"].as_i64().ok_or("date")? >= since {
                    rows.push(entry)
                }
            }
        }
        let more = match source {
            "stripe" => data["has_more"].as_bool().ok_or("pagination")?,
            "polar" => {
                data["pagination"]["max_page"]
                    .as_i64()
                    .ok_or("pagination")?
                    > page
            }
            "lemon" => {
                data["links"]["next"].is_string()
                    || data["meta"]["page"]["lastPage"]
                        .as_i64()
                        .is_some_and(|last| last > page)
            }
            "paddle" => data["meta"]["pagination"]["has_more"]
                .as_bool()
                .ok_or("pagination")?,
            _ => list.len() == 50,
        };
        if older || !more {
            return Ok(rows);
        }
        if list.is_empty() {
            return Err("pagination".into());
        }
    }
    Err("page-limit".into())
}

#[tauri::command]
pub async fn widget_report(source: String, parameter: String) -> Result<Value, String> {
    let kind = source.as_str();
    let client = http()?;
    if kind == "air-quality" {
        let (a, b) = parameter.split_once(',').ok_or("location")?;
        let lat = a.parse::<f64>().map_err(|_| "location")?;
        let lon = b.parse::<f64>().map_err(|_| "location")?;
        if !(-90.0..=90.).contains(&lat) || !(-180.0..=180.).contains(&lon) {
            return Err("location".into());
        }
        let data=request(client.get(format!("https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lat}&longitude={lon}&current=us_aqi,pm2_5"))).await?;
        let index = data["current"]["us_aqi"].as_f64().ok_or("unavailable")?;
        return Ok(json!({"value":format!("US AQI {index}"),"detail":"CAMS · Open-Meteo"}));
    }
    let name = match kind {
        "youtube" => "youtube.key",
        "x" => "x.key",
        "instagram" => "instagram.key",
        "tiktok" => "tiktok.key",
        "supabase" => "supabase.key",
        "shopify" => "shopify.key",
        "dub" => "dub.key",
        "datafast" => "datafast.key",
        "github-inbox" => "github.token",
        "linear" => "linear.key",
        "plausible" => "plausible.key",
        "polar" => "polar.key",
        "stripe" => "stripe.key",
        "paddle" => "paddle.key",
        "lemon" => "lemon.key",
        "dodo" => "dodo.key",
        _ => return Err("provider".into()),
    };
    let key = crate::secrets::read(name)
        .filter(|s| !s.is_empty())
        .ok_or("no-key")?;
    if kind == "shopify" {
        return shop_sales(&client, &key, &parameter).await;
    }
    if let Some(req) = metric_request(&client, kind, &parameter, &key)? {
        return metric(kind, &request(req).await?);
    }
    match kind {
        "github-inbox" => {
            let data = request(
                client
                    .get("https://api.github.com/notifications?per_page=100")
                    .header("User-Agent", "Crest")
                    .bearer_auth(key),
            )
            .await?;
            let alerts = data.as_array().ok_or("response")?;
            Ok(json!({"value":count(100,alerts.len()),"detail":"GitHub · unread"}))
        }
        "linear" => {
            let data=request(client.post("https://api.linear.app/graphql").header("Authorization",key)
              .json(&json!({"query":"{ viewer { assignedIssues(first: 50, filter: { state: { type: { nin: [\"completed\", \"canceled\"] } } }) { nodes { id } } } }"}))).await?;
            let tasks = data["data"]["viewer"]["assignedIssues"]["nodes"]
                .as_array()
                .ok_or("permission")?;
            Ok(json!({"value":count(50,tasks.len()),"detail":"Linear · assigned"}))
        }
        "plausible" => {
            if parameter.is_empty() || parameter.len() > 253 {
                return Err("site".into());
            }
            let data = request(
                client
                    .post("https://plausible.io/api/v2/query")
                    .bearer_auth(key)
                    .json(&json!({"site_id":parameter,"metrics":["visitors"],"date_range":"day"})),
            )
            .await?;
            let n = data["results"][0]["metrics"][0]
                .as_u64()
                .ok_or("response")?;
            Ok(json!({"value":n.to_string(),"detail":"Plausible · visitors today"}))
        }
        _ => {
            let since = (crate::now_ms() / 1000) as i64 - 31 * 86400;
            let mut rows = sales(kind, &key, since).await?;
            if kind == "dodo" {
                rows.extend(sales("dodo-refunds", &key, since).await?);
            }
            Ok(json!({"sales":rows}))
        }
    }
}
fn count(limit: usize, n: usize) -> String {
    if n >= limit {
        format!("{n}+")
    } else {
        n.to_string()
    }
}

#[test]
fn sale_fixtures() {
    let mut data = json!({"created":123,"amount":-100,"type":"refund","currency":"eur"});
    assert_eq!(sale("stripe", &data).unwrap().unwrap()["amount"], "-100");
    data["type"] = json!("payout");
    assert!(sale("stripe", &data).unwrap().is_none());
    let mut order = json!({"created_at":"2026-11-27T08:00:00Z","total_amount":2400,"paid":true,"currency":"USD","refunded_amount":1000,"refunded_tax_amount":200});
    assert_eq!(sale("polar", &order).unwrap().unwrap()["amount"], "1200");
    order["refunded_amount"] = Value::Null;
    assert!(sale("polar", &order).is_err());
    assert!(sale("dodo-refunds", &order).is_err());
    assert_eq!(count(100, 100), "100+");
}

fn metric_request(
    client: &reqwest::Client,
    kind: &str,
    input: &str,
    token: &str,
) -> Result<Option<reqwest::RequestBuilder>, String> {
    let handle = input.trim().trim_start_matches('@');
    let safe = !handle.is_empty()
        && handle.len() <= 96
        && handle
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.'));
    let req = match kind {
        "youtube" => {
            if !safe {
                return Err("handle".into());
            }
            client
                .get(
                    Url::parse_with_params(
                        "https://www.googleapis.com/youtube/v3/channels",
                        &[("part", "statistics"), ("forHandle", handle)],
                    )
                    .map_err(|_| "handle")?,
                )
                .header("X-Goog-Api-Key", token)
        }
        "x" => {
            if !safe
                || handle.len() > 15
                || !handle
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                return Err("handle".into());
            }
            client
                .get(format!(
                    "https://api.x.com/2/users/by/username/{handle}?user.fields=public_metrics"
                ))
                .bearer_auth(token)
        }
        "instagram" => client
            .get("https://graph.instagram.com/v27.0/me?fields=followers_count")
            .bearer_auth(token),
        "tiktok" => client
            .get("https://open.tiktokapis.com/v2/user/info/?fields=follower_count")
            .bearer_auth(token),
        "supabase" => client
            .get("https://api.supabase.com/v1/projects")
            .bearer_auth(token),
        "dub" => client
            .get("https://api.dub.co/analytics?event=clicks&interval=24h")
            .bearer_auth(token),
        "datafast" => {
            if !token.starts_with("dft_")
                || input.is_empty()
                || input.len() > 128
                || !input
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                return Err("site".into());
            }
            client
                .get(
                    Url::parse_with_params(
                        "https://datafa.st/api/v1/analytics/realtime",
                        &[("websiteId", input), ("fields", "visitors")],
                    )
                    .map_err(|_| "site")?,
                )
                .bearer_auth(token)
        }
        _ => return Ok(None),
    };
    Ok(Some(req))
}

// Return a single count. Project names, database metadata and social profiles stay out of IPC.
fn metric(kind: &str, data: &Value) -> Result<Value, String> {
    let (count, detail) = match kind {
        "youtube" => {
            let stats = &data["items"][0]["statistics"];
            if stats["hiddenSubscriberCount"] != false {
                return Err("unavailable".into());
            }
            (
                stats["subscriberCount"]
                    .as_str()
                    .and_then(|n| n.parse::<u64>().ok()),
                "YouTube · subscribers (rounded)",
            )
        }
        "x" => (
            data["data"]["public_metrics"]["followers_count"].as_u64(),
            "X · followers",
        ),
        "instagram" => (data["followers_count"].as_u64(), "Instagram · followers"),
        "tiktok" => (
            data["data"]["user"]["follower_count"].as_u64(),
            "TikTok · followers",
        ),
        "supabase" => (
            data.as_array().map(|projects| projects.len() as u64),
            "Supabase · projects",
        ),
        "dub" => (data["clicks"].as_u64(), "Dub · clicks in 24 h"),
        "datafast" if data["status"] == "success" => (
            data["data"][0]["visitors"].as_u64(),
            "DataFast · visitors in 10 min",
        ),
        _ => return Err("response".into()),
    };
    Ok(json!({"value":count.ok_or("unavailable")?.to_string(),"detail":detail}))
}

#[test]
fn scoped_reporting_fixtures() {
    let client = http().unwrap();
    for (kind, data) in [
        (
            "youtube",
            json!({"items":[{"statistics":{"subscriberCount":"1","hiddenSubscriberCount":false}}]}),
        ),
        (
            "x",
            json!({"data":{"public_metrics":{"followers_count":1}}}),
        ),
        ("instagram", json!({"followers_count":1})),
        ("tiktok", json!({"data":{"user":{"follower_count":1}}})),
        ("supabase", json!([{"name":"PRIVATE"}])),
        ("dub", json!({"clicks":1})),
        (
            "datafast",
            json!({"status":"success","data":[{"visitors":1}]}),
        ),
    ] {
        let req = metric_request(&client, kind, "example", "dft_FIXTURE")
            .unwrap()
            .unwrap()
            .build()
            .unwrap();
        assert_eq!(req.method(), reqwest::Method::GET);
        assert_eq!(req.url().scheme(), "https");
        assert!(!req.url().as_str().contains("FIXTURE"));
        let result = metric(kind, &data).unwrap();
        assert_eq!(result["value"], "1");
        assert!(!result.to_string().contains("PRIVATE"));
        assert!(metric(kind, &json!({})).is_err());
    }
    assert!(metric(
        "youtube",
        &json!({"items":[{"statistics":{"subscriberCount":"4","hiddenSubscriberCount":true}}]})
    )
    .is_err());
    assert!(metric_request(&client, "x", "a#b", "test").is_err());
    assert!(metric_request(&client, "datafast", "example", "df_website").is_err());
    assert_eq!(metric("dub", &json!({"clicks":0})).unwrap()["value"], "0");
}

fn shop_domain(saved: &str, parameter: &str) -> Result<(String, String), String> {
    let config: Value = serde_json::from_str(saved).map_err(|_| "site")?;
    let shop = text(&config, "shop")?;
    if shop != parameter
        || !(2..=63).contains(&shop.len())
        || shop.starts_with('-')
        || shop.ends_with('-')
        || !shop
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
    {
        return Err("site".into());
    }
    Ok((
        format!("https://{shop}.myshopify.com/admin/api/2026-10/graphql.json"),
        text(&config, "key")?.to_string(),
    ))
}
fn shop_page(
    response: &Value,
    seen: &mut HashSet<String>,
    rows: &mut Vec<Value>,
) -> Result<Option<String>, String> {
    if let Some(errors) = response["errors"].as_array().filter(|v| !v.is_empty()) {
        return Err(if errors
            .iter()
            .any(|e| e["extensions"]["code"] == "THROTTLED")
        {
            "rate-limit"
        } else {
            "permission"
        }
        .into());
    }
    let orders = &response["data"]["orders"];
    for node in orders["nodes"].as_array().ok_or("response")? {
        if node["test"].as_bool().ok_or("response")? {
            continue;
        }
        if !seen.insert(text(node, "id")?.to_owned()) {
            return Err("pagination".into());
        }
        let money = &node["netPaymentSet"]["shopMoney"];
        let at = text(node, "createdAt")?
            .parse::<jiff::Timestamp>()
            .map_err(|_| "date")?
            .as_second();
        let amount = text(money, "amount")?;
        if amount.len() > 64 {
            return Err("amount".into());
        }
        rows.push(json!({"currency":text(money,"currencyCode")?,"amount":amount,"at":at}));
    }
    let page = &orders["pageInfo"];
    if page["hasNextPage"].as_bool().ok_or("pagination")? {
        Ok(Some(text(page, "endCursor")?.to_owned()))
    } else {
        Ok(None)
    }
}

async fn shop_sales(
    client: &reqwest::Client,
    saved: &str,
    parameter: &str,
) -> Result<Value, String> {
    // The destination is bound to the stored token, never a caller-supplied URL.
    let (endpoint, token) = shop_domain(saved, parameter)?;
    let mut cursor = None::<String>;
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    let since = jiff::Timestamp::from_second((crate::now_ms() / 1000) as i64 - 31 * 86400)
        .map_err(|_| "date")?;
    let query="query Activity($after:String,$filter:String!){ orders(first:50,after:$after,query:$filter,sortKey:CREATED_AT){ pageInfo{hasNextPage endCursor} nodes{id test createdAt netPaymentSet{shopMoney{amount currencyCode}}} } }";
    for _ in 0..20 {
        let body = json!({"query":query,"variables":{"after":cursor,"filter":format!("created_at:>='{since}'")}});
        let data = request(
            client
                .post(&endpoint)
                .header("X-Shopify-Access-Token", &token)
                .json(&body),
        )
        .await?;
        cursor = shop_page(&data, &mut seen, &mut rows)?;
        if cursor.is_none() {
            return Ok(json!({"sales":rows}));
        }
    }
    Err("page-limit".into())
}

#[test]
fn shop_scopes_and_pages() {
    let token = r#"{"shop":"example","key":"fixture"}"#;
    assert!(shop_domain(token, "example")
        .unwrap()
        .0
        .starts_with("https://example.myshopify.com/"));
    assert!(shop_domain(token, "other").is_err());
    assert!(shop_domain(r#"{"shop":"x.example","key":"fixture"}"#, "x.example").is_err());
    let page = json!({"data":{"orders":{"pageInfo":{"hasNextPage":true,"endCursor":"next"},"nodes":[{"test":true},{"test":false,"id":"one","createdAt":"2026-11-27T08:00:00Z","netPaymentSet":{"shopMoney":{"amount":"12.51","currencyCode":"GBP"}}}]}}});
    let mut seen = HashSet::new();
    let mut rows = Vec::new();
    assert_eq!(
        shop_page(&page, &mut seen, &mut rows).unwrap().as_deref(),
        Some("next")
    );
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["amount"], "12.51");
    assert!(shop_page(&page, &mut seen, &mut rows).is_err());
    assert_eq!(
        shop_page(
            &json!({"errors":[{"extensions":{"code":"THROTTLED"}}]}),
            &mut seen,
            &mut rows
        )
        .unwrap_err(),
        "rate-limit"
    );
}
