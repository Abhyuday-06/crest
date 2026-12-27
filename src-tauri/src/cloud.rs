//! Optional personal calendar connections. The webview only sees selected
//! calendar metadata, event fields and short errors. Credentials never leave Rust.
use crate::secrets::{grant, save_grant};
use crate::trading::sign::random_hex;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{Client, RequestBuilder, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    sync::Mutex,
};

const MS: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/";
const GRAPH: &str = "https://graph.microsoft.com/v1.0/me/calendars";
const CAL: &str = "https://www.googleapis.com/calendar/v3/calendars";
static LOCK: Mutex<()> = Mutex::const_new(());
#[derive(Serialize, Deserialize)]
struct Grant {
    client: String,
    refresh: String,
    write: bool,
    generation: String,
}

fn google(provider: &str) -> Result<bool, String> {
    match provider {
        "google" => Ok(true),
        "outlook" => Ok(false),
        _ => Err("provider".into()),
    }
}
pub(crate) fn http() -> Result<Client, String> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(18))
        .build()
        .map_err(|_| "offline".into())
}
fn status(n: u16) -> Result<(), String> {
    match n {
        200..=299 => Ok(()),
        401 | 403 => Err("permission".into()),
        409 => Err("conflict".into()),
        429 => Err("rate-limit".into()),
        400 => Err("request".into()),
        _ => Err("provider".into()),
    }
}
pub(crate) async fn request(req: RequestBuilder) -> Result<Value, String> {
    let mut r = req.send().await.map_err(|_| "offline")?;
    status(r.status().as_u16())?;
    let mut buf = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| "offline")? {
        if buf.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err("too-large".into());
        }
        buf.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&buf).map_err(|_| "response".into())
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str, String> {
    v[k].as_str()
        .filter(|v| !v.is_empty())
        .ok_or_else(|| "response".into())
}
fn encoded(params: &[(&str, &str)]) -> String {
    let mut u = Url::parse("https://localhost").unwrap();
    u.query_pairs_mut().extend_pairs(params);
    u.query().unwrap_or("").into()
}
pub(crate) async fn token(g: bool, params: &[(&str, &str)]) -> Result<Value, String> {
    let url = if g {
        "https://oauth2.googleapis.com/token".into()
    } else {
        format!("{MS}token")
    };
    request(
        http()?
            .post(url)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(encoded(params)),
    )
    .await
}
fn save(p: &str, record: &Grant) -> Result<(), String> {
    save_grant(
        p,
        Some(&serde_json::to_string(record).map_err(|_| "credential-store")?),
    )
}
async fn access(p: &str, generation: &str, write: bool) -> Result<String, String> {
    let g = google(p)?;
    let _lock = LOCK.lock().await;
    let mut data: Grant =
        serde_json::from_str(&grant(p).ok_or("disconnected")?).map_err(|_| "disconnected")?;
    if data.generation != generation || (write && !data.write) {
        return Err("permission".into());
    }
    let mut fields = vec![
        ("grant_type", "refresh_token"),
        ("client_id", &*data.client),
        ("refresh_token", &*data.refresh),
    ];
    let secret = grant("google.desktop");
    if let Some(s) = secret.as_deref().filter(|_| g) {
        fields.push(("client_secret", s))
    }
    let next = token(g, &fields).await?;
    if let Ok(fresh) = field(&next, "refresh_token") {
        data.refresh = fresh.into();
        save(p, &data)?;
    }
    Ok(field(&next, "access_token")?.to_owned())
}
fn parse_callback(line: &str, state: &str) -> Option<Result<String, String>> {
    let path = line.strip_prefix("GET ")?.split_whitespace().next()?;
    if !path.starts_with("/?") {
        return None;
    }
    let url = Url::parse(&format!("http://127.0.0.1{path}")).ok()?;
    let value = |name: &str| {
        url.query_pairs()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
    };
    if value("state")? != state {
        return None;
    }
    if let Some(error) = value("error") {
        return Some(Err(match error.as_str() {
            "access_denied" => "cancelled",
            "admin_policy_enforced" | "org_internal" => "admin",
            _ => "permission",
        }
        .into()));
    }
    value("code").filter(|v| !v.is_empty()).map(Ok)
}
async fn receive(listener: TcpListener, state: &str) -> Result<String, String> {
    use tokio::io::AsyncReadExt;
    // A browser can preconnect, close a socket, or request a favicon before
    // sending the callback. Only a reply for this attempt completes the wait.
    loop {
        let (mut stream, _) = listener.accept().await.map_err(|_| "loopback")?;
        let mut line = String::new();
        if !matches!(
            tokio::time::timeout(
                Duration::from_secs(2),
                BufReader::new((&mut stream).take(8192)).read_line(&mut line)
            )
            .await,
            Ok(Ok(1..))
        ) || !line.ends_with('\n')
        {
            continue;
        }
        let Some(result) = parse_callback(&line, state) else {
            let _ = stream
                .write_all(
                    b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                )
                .await;
            continue;
        };
        let message = if result.is_ok() {
            "Return to Crest to check the connection. You can close this tab."
        } else {
            "Sign-in was not approved. Return to Crest to try again."
        };
        let response = format!("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{message}");
        let _ = stream.write_all(response.as_bytes()).await;
        return result;
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SignInBrowser {
    Default,
    Chrome,
}

pub(crate) fn chrome_path() -> Option<std::path::PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(|root| std::path::PathBuf::from(root).join(r"Google\Chrome\Application\chrome.exe"))
        .find(|path| path.is_absolute() && path.is_file())
}

async fn launch_sign_in(url: String, browser: SignInBrowser) -> Result<(), String> {
    // ShellExecute can wait on the default handler. Don't block cancellation.
    let launch = tauri::async_runtime::spawn_blocking(move || match browser {
        SignInBrowser::Default => crate::open_url(&url),
        SignInBrowser::Chrome => {
            let mut chrome = std::process::Command::new(chrome_path().ok_or("browser")?);
            chrome.args(["--new-window", &url]);
            crate::spawn_and_reap(chrome).map_err(|_| "browser".to_owned())
        }
    });
    match tokio::time::timeout(Duration::from_secs(15), launch).await {
        Ok(Ok(Ok(()))) => Ok(()),
        _ => Err("browser".into()),
    }
}

/// Shared system-browser PKCE flow. A Gmail grant never substitutes for a calendar grant.
pub(crate) async fn authorize(
    g: bool,
    client: &str,
    desktop_key: &str,
    scope: &str,
    choose_account: Option<SignInBrowser>,
) -> Result<Value, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "loopback")?;
    let redirect = format!(
        "http://127.0.0.1:{}/",
        listener.local_addr().map_err(|_| "loopback")?.port()
    );
    let state = random_hex(32)?;
    let verifier = random_hex(32)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let auth = if g {
        "https://accounts.google.com/o/oauth2/v2/auth".into()
    } else {
        format!("{MS}authorize")
    };
    let mut args = vec![
        ("client_id", client),
        ("response_type", "code"),
        ("redirect_uri", &*redirect),
        ("scope", scope),
        ("code_challenge", &*challenge),
        ("code_challenge_method", "S256"),
        ("state", &*state),
    ];
    if g {
        args.extend([
            ("access_type", "offline"),
            (
                "prompt",
                if choose_account.is_some() {
                    "select_account consent"
                } else {
                    "consent"
                },
            ),
        ])
    }
    launch_sign_in(
        format!("{auth}?{}", encoded(&args)),
        choose_account.unwrap_or(SignInBrowser::Default),
    )
    .await?;
    let code = tokio::time::timeout(Duration::from_secs(180), receive(listener, &state))
        .await
        .map_err(|_| "timeout")??;
    let mut fields = vec![
        ("grant_type", "authorization_code"),
        ("code", &*code),
        ("redirect_uri", &*redirect),
        ("client_id", client),
        ("code_verifier", &*verifier),
    ];
    if g && !desktop_key.is_empty() {
        fields.push(("client_secret", desktop_key))
    }
    token(g, &fields).await
}

#[tauri::command]
pub async fn cloud_connect(
    provider: String,
    client: String,
    write: bool,
    desktop_key: String,
) -> Result<Value, String> {
    let g = google(&provider)?;
    if !(8..=220).contains(&client.len())
        || !client
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        || (!g && !desktop_key.is_empty())
    {
        return Err("client-id".into());
    }
    let scope=match(g,write){
        (true,true)=>"https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events",
        (true,false)=>"https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly",
        (false,true)=>"offline_access Calendars.ReadWrite",
        (false,false)=>"offline_access Calendars.Read"
    };
    let creds = authorize(g, &client, &desktop_key, scope, None).await?;
    let refresh = field(&creds, "refresh_token")?.to_owned();
    let url = if g {
        "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250"
    } else {
        "https://graph.microsoft.com/v1.0/me/calendars?$top=100&$select=id,name,canEdit"
    };
    let list = request(http()?.get(url).bearer_auth(field(&creds, "access_token")?)).await?;
    let choices: Vec<_> = list[if g { "items" } else { "value" }]
        .as_array()
        .ok_or("response")?
        .iter()
        .filter_map(|v| {
            let id = field(v, "id").ok()?;
            let name = field(v, if g { "summary" } else { "name" }).ok()?;
            let can = if g {
                matches!(v["accessRole"].as_str(), Some("writer" | "owner"))
            } else {
                v["canEdit"] == true
            };
            Some(json!({"id":id,"name":name,"write":can&&write}))
        })
        .collect();
    if choices.is_empty() {
        return Err("no-calendars".into());
    }
    let data = Grant {
        client,
        refresh,
        write,
        generation: random_hex(16)?,
    };
    let _lock = LOCK.lock().await;
    if g {
        save_grant(
            "google.desktop",
            (!desktop_key.is_empty()).then_some(desktop_key.as_str()),
        )?;
    }
    save(&provider, &data)?;
    Ok(json!({"choices":choices,"generation":data.generation}))
}
#[tauri::command]
pub async fn cloud_disconnect(provider: String) -> Result<(), String> {
    let g = google(&provider)?;
    let _lock = LOCK.lock().await;
    save_grant(&provider, None)?;
    if g {
        save_grant("google.desktop", None)?;
    }
    Ok(())
}
fn events_url(g: bool, calendar: &str, read: bool) -> Result<Url, String> {
    if calendar.is_empty() || calendar.len() > 1024 || matches!(calendar, "." | "..") {
        return Err("calendar".into());
    }
    let mut url = Url::parse(if g { CAL } else { GRAPH }).unwrap();
    url.path_segments_mut()
        .unwrap()
        .push(calendar)
        .push(if g || !read { "events" } else { "calendarView" });
    Ok(url)
}

#[tauri::command]
pub async fn cloud_events(
    provider: String,
    calendar: String,
    generation: String,
) -> Result<Vec<Value>, String> {
    let g = google(&provider)?;
    let token = access(&provider, &generation, false).await?;
    let mut url = events_url(g, &calendar, true)?;
    let now = crate::now_ms() as i64;
    let iso = |offset: i64| {
        jiff::Timestamp::from_millisecond(now + offset * 86400000)
            .unwrap()
            .to_string()
    };
    if g {
        url.query_pairs_mut().extend_pairs([
            ("singleEvents", "true"),
            ("timeMin", &iso(-60)),
            ("timeMax", &iso(94)),
            ("maxResults", "500"),
            (
                "fields",
                "nextPageToken,items(id,status,summary,start,end,location,hangoutLink)",
            ),
        ]);
    } else {
        url.query_pairs_mut().extend_pairs([
            ("startDateTime", iso(-60)),
            ("endDateTime", iso(94)),
            ("$top", "500".into()),
            (
                "$select",
                "id,subject,start,end,location,isAllDay,isCancelled,onlineMeeting".into(),
            ),
        ]);
    }
    let client = http()?;
    let mut items = Vec::new();
    let first = url.clone();
    for _ in 0..12 {
        let page = request(client.get(url.clone()).bearer_auth(&token)).await?;
        let events = page[if g { "items" } else { "value" }]
            .as_array()
            .ok_or("response")?;
        for v in events {
            if v["isCancelled"] == true || v["status"] == "cancelled" {
                continue;
            }
            let all = v["isAllDay"] == true || v["start"]["date"].is_string();
            let at = |k: &str| {
                v[k]["date"]
                    .as_str()
                    .or_else(|| v[k]["dateTime"].as_str())
                    .unwrap_or("")
            };
            items.push(
                json!({"id":field(v,"id")?,"title":if g{&v["summary"]}else{&v["subject"]},
                "allDay":all,"start":at("start"),"end":at("end"),
                "location":if g{&v["location"]}else{&v["location"]["displayName"]},
                "url":if g{&v["hangoutLink"]}else{&v["onlineMeeting"]["joinUrl"]}}),
            );
        }
        let Ok(next) = field(
            &page,
            if g {
                "nextPageToken"
            } else {
                "@odata.nextLink"
            },
        ) else {
            return Ok(items);
        };
        if g {
            url = first.clone();
            url.query_pairs_mut().append_pair("pageToken", next);
        } else {
            url = Url::parse(next).map_err(|_| "pagination")?;
            if url.origin() != first.origin() || !url.path().starts_with("/v1.0/") {
                return Err("pagination".into());
            }
        }
    }
    Err("too-large".into())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appointment {
    id: String,
    title: String,
    start: String,
    end: String,
    location: String,
    all_day: bool,
}
fn body(g: bool, e: &Appointment) -> Result<Value, String> {
    if e.id.len() != 32
        || !e
            .id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        || e.title.trim().is_empty()
        || e.title.len() > 640
        || e.location.len() > 2048
        || e.start >= e.end
    {
        return Err("appointment".into());
    }
    let stamp = |s: &str| -> Result<Value, String> {
        if e.all_day {
            s.parse::<jiff::civil::Date>().map_err(|_| "date")?;
            return Ok(if g {
                json!({"date":s})
            } else {
                json!({"dateTime":format!("{s}T00:00:00"),"timeZone":"UTC"})
            });
        }
        s.parse::<jiff::Timestamp>().map_err(|_| "date")?;
        if !s.ends_with('Z') {
            return Err("date".into());
        }
        Ok(if g {
            json!({"dateTime":s})
        } else {
            json!({"dateTime":s.trim_end_matches('Z'),"timeZone":"UTC"})
        })
    };
    let mut payload = if g {
        json!({"id":e.id,"summary":e.title,"location":e.location})
    } else {
        json!({"transactionId":e.id,"subject":e.title,"isAllDay":e.all_day,"location":{"displayName":e.location}})
    };
    payload["start"] = stamp(&e.start)?;
    payload["end"] = stamp(&e.end)?;
    Ok(payload)
}
#[tauri::command]
pub async fn cloud_create(
    provider: String,
    calendar: String,
    generation: String,
    event: Appointment,
) -> Result<String, String> {
    let g = google(&provider)?;
    let url = events_url(g, &calendar, false)?;
    let payload = body(g, &event)?;
    let token = access(&provider, &generation, true).await?;
    let client = http()?;
    let created = request(client.post(url.clone()).bearer_auth(&token).json(&payload)).await;
    let result = if g && matches!(created.as_ref().map_err(String::as_str), Err("conflict")) {
        let mut check = url;
        check.path_segments_mut().unwrap().push(&event.id);
        let prior = request(client.get(check).bearer_auth(&token)).await?;
        if prior["id"] != event.id
            || prior["summary"] != event.title
            || prior["status"] == "cancelled"
        {
            return Err("conflict".into());
        }
        prior
    } else {
        created?
    };
    Ok(field(&result, "id")?.to_owned())
}

#[tokio::test]
async fn callback_waits_for_the_right_browser_reply() {
    use tokio::{io::AsyncReadExt, net::TcpStream};
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let endpoint = listener.local_addr().unwrap();
    let task = tokio::spawn(receive(listener, "wanted"));
    drop(TcpStream::connect(endpoint).await.unwrap());
    for (path, status) in [
        ("/favicon.ico", "404"),
        ("/?state=old&code=ignored", "404"),
        ("/?state=wanted&code=accepted", "200"),
    ] {
        let mut client = TcpStream::connect(endpoint).await.unwrap();
        client
            .write_all(format!("GET {path} HTTP/1.1\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut response = String::new();
        tokio::time::timeout(Duration::from_secs(3), client.read_to_string(&mut response))
            .await
            .unwrap()
            .unwrap();
        assert!(response.starts_with(&format!("HTTP/1.1 {status}")));
        assert!(!response.contains("wanted") && !response.contains("accepted"));
    }
    assert_eq!(task.await.unwrap().unwrap(), "accepted");
}

#[test]
fn callback_only_reports_denial_for_the_active_attempt() {
    assert!(parse_callback("GET /?error=access_denied&state=old HTTP/1.1", "new").is_none());
    for (error, reason) in [
        ("access_denied", "cancelled"),
        ("admin_policy_enforced", "admin"),
        ("other", "permission"),
    ] {
        let request = format!("GET /?error={error}&state=new HTTP/1.1");
        assert_eq!(
            parse_callback(&request, "new"),
            Some(Err(reason.to_owned()))
        );
    }
}

#[test]
fn fixtures() {
    assert_eq!(
        parse_callback("GET /?code=x&state=abc HTTP/1.1", "abc"),
        Some(Ok("x".to_owned()))
    );
    assert!(parse_callback("GET /?code=x&state=xyz HTTP/1.1", "abc").is_none());
    assert_eq!(status(429), Err("rate-limit".into()));
    assert!(status(403).is_err());
    assert!(events_url(true, "../foo", true)
        .unwrap()
        .as_str()
        .contains("%2F"));
    let e = Appointment {
        id: "a".repeat(32),
        title: "Gym".into(),
        location: String::new(),
        start: "2027-01-01T01:30:00.000Z".into(),
        end: "2027-01-01T02:30:00.000Z".into(),
        all_day: false,
    };
    let a = body(true, &e).unwrap();
    let b = body(false, &e).unwrap();
    assert_eq!(a["id"], b["transactionId"]);
    assert_eq!(a, body(true, &e).unwrap());
    assert_eq!(b["start"]["timeZone"], "UTC");
}
