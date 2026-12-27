//! Gmail for the Windows dock. All OAuth material stays in this process and Windows Credential Manager.
//! Inbox polling is metadata-only. The dock can request one selected message as text after consent.
mod reader;
use crate::{
    cloud::{authorize, chrome_path, http, request, token, SignInBrowser},
    picker::{self, Pick},
    secrets::{grant, save_grant},
};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Read,
    sync::LazyLock,
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, Mutex};

const GMAIL: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
const SCOPE: &str = "https://www.googleapis.com/auth/gmail.metadata";
const READ: &str = "https://www.googleapis.com/auth/gmail.readonly";
const MODIFY: &str = "https://www.googleapis.com/auth/gmail.modify";
const APP: &str = "gmail.desktop";
const INDEX: &str = "gmail.accounts";
const LIMIT: usize = 12;
static MANAGE: Mutex<()> = Mutex::const_new(());
enum Control {
    Cancel,
    Chrome,
}
struct Pending {
    id: String,
    control: mpsc::Sender<Control>,
}
static PENDING: std::sync::Mutex<Option<Pending>> = std::sync::Mutex::new(None);

// The connect command owns MANAGE. Controls must reach it without waiting
// behind that lock. A delayed click must never affect the next connection.
fn signal(pending: Option<&Pending>, id: &str, control: Control) -> Result<(), String> {
    let active = pending.filter(|p| p.id == id).ok_or("expired")?;
    active
        .control
        .try_send(control)
        .map_err(|_| "expired".into())
}

async fn interruptible<T, F, Fut>(
    mut browser: SignInBrowser,
    mut commands: mpsc::Receiver<Control>,
    start: F,
) -> Result<T, String>
where
    F: Fn(SignInBrowser) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    loop {
        tokio::select! {
            biased;
            command = commands.recv() => match command {
                Some(Control::Chrome) => browser = SignInBrowser::Chrome,
                _ => return Err("stopped".into()),
            },
            result = start(browser) => return result,
        }
        // Dropping the previous future closes its listener. A retry creates a
        // separate port, state and PKCE challenge. No URL goes to the webview.
    }
}

async fn sign_in(
    app: &Desktop,
    id: &str,
    browser: SignInBrowser,
    reading: bool,
    modify: bool,
) -> Result<(Session, Account), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("request".into());
    }
    let (control, commands) = mpsc::channel(2);
    *PENDING.lock().unwrap() = Some(Pending {
        id: id.to_owned(),
        control,
    });
    let result = interruptible(browser, commands, |browser| async move {
        let cred = authorize(
            true,
            &app.client_id,
            &app.client_secret,
            if modify {
                MODIFY
            } else if reading {
                READ
            } else {
                SCOPE
            },
            Some(browser),
        )
        .await?;
        if modify && !allows_scope(&cred, MODIFY) {
            return Err("modify-access".into());
        }
        if reading && !modify && !allows_reading(&cred) {
            return Err("read-access".into());
        }
        let login = session(&cred)?;
        let user = request(profile(&http()?, &login.access)).await?;
        let account = Account {
            email: field(&user, "emailAddress")?.to_owned(),
            refresh: field(&cred, "refresh_token")?.to_owned(),
            reading,
            modify,
            auto_read: false,
        };
        Ok((login, account))
    })
    .await;
    *PENDING.lock().unwrap() = None;
    result
}
static CACHE: LazyLock<Mutex<HashMap<String, Session>>> = LazyLock::new(Default::default);
use crate::gmail_desktop::{parse_app, Desktop};
const BUNDLED: &str = include_str!(concat!(env!("OUT_DIR"), "/gmail-client.json"));

fn desktop() -> Result<Desktop, String> {
    // Keep existing refresh tokens tied to the desktop client that issued them.
    match grant(APP) {
        Some(raw) => serde_json::from_str(&raw).map_err(|_| "credential-store".into()),
        None if !BUNDLED.is_empty() => serde_json::from_str(BUNDLED).map_err(|_| "desktop".into()),
        None => Err("disconnected".into()),
    }
}
#[derive(Deserialize, Serialize)]
struct Account {
    email: String,
    refresh: String,
    #[serde(default)]
    reading: bool,
    #[serde(default)]
    modify: bool,
    #[serde(default)]
    auto_read: bool,
}
fn allows_reading(token: &Value) -> bool {
    allows_scope(token, READ) || allows_scope(token, MODIFY)
}
fn allows_scope(token: &Value, requested: &str) -> bool {
    // OAuth servers can omit scope when granting exactly the requested scope.
    token.get("scope").is_none_or(|v| {
        v.as_str()
            .is_some_and(|s| s.split_ascii_whitespace().any(|scope| scope == requested))
    })
}
struct Session {
    access: String,
    until: Instant,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Message {
    id: String,
    thread: String,
    sender: String,
    subject: String,
    at: u64,
}

fn load<T: serde::de::DeserializeOwned>(name: &str) -> Result<T, String> {
    serde_json::from_str(&grant(name).ok_or("disconnected")?).map_err(|_| "credential-store".into())
}
fn store(name: &str, val: &impl Serialize) -> Result<(), String> {
    let value = serde_json::to_string(val).map_err(|_| "credential-store")?;
    save_grant(name, Some(&value)).map_err(|_| "credential-store".into())
}
fn ids() -> Result<Vec<String>, String> {
    let Some(s) = grant(INDEX) else {
        return Ok(vec![]);
    };
    let keys: Vec<String> = serde_json::from_str(&s).map_err(|_| "credential-store")?;
    if keys.iter().all(|id| valid_key(id)) {
        Ok(keys)
    } else {
        Err("credential-store".into())
    }
}
fn valid_key(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit())
}
fn key_of(email: &str) -> String {
    format!(
        "{:x}",
        Sha256::digest(email.trim().to_lowercase().as_bytes())
    )[..32]
        .to_owned()
}
fn slot(key: &str) -> String {
    format!("gmail.user.{key}")
}
fn account(key: &str) -> Result<Account, String> {
    if !valid_key(key) {
        return Err("request".into());
    }
    load(&slot(key))
}
fn summary() -> Result<Value, String> {
    let mut accounts = vec![];
    for key in ids()? {
        let (email, reading, modify, auto_read) = account(&key)
            .map(|a| (a.email, a.reading, a.modify, a.modify && a.auto_read))
            .unwrap_or_default();
        accounts.push(
            json!({"key":key,"email":email,"reading":reading,"modify":modify,"autoRead":auto_read}),
        );
    }
    let local = grant(APP).is_some();
    Ok(
        json!({"configured":local || !BUNDLED.is_empty(), "local":local, "chrome":chrome_path().is_some(), "accounts":accounts}),
    )
}
fn profile(api: &Client, access: &str) -> reqwest::RequestBuilder {
    api.get(format!("{GMAIL}/profile?fields=emailAddress,historyId"))
        .bearer_auth(access)
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str, String> {
    v[k].as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "response".into())
}
fn session(v: &Value) -> Result<Session, String> {
    let ttl = v["expires_in"]
        .as_u64()
        .unwrap_or(3600)
        .min(3600)
        .saturating_sub(90);
    Ok(Session {
        access: field(v, "access_token")?.to_owned(),
        until: Instant::now() + Duration::from_secs(ttl),
    })
}

#[tauri::command]
pub async fn gmail_manage(
    window: tauri::WebviewWindow,
    action: String,
    key: String,
    attempt: Option<String>,
    reading: Option<bool>,
    modify: Option<bool>,
) -> Result<Value, String> {
    if window.label() != "notch" {
        return Err("request".into());
    }
    let attempt = attempt.as_deref().unwrap_or_default();
    if matches!(action.as_str(), "cancel" | "chrome") {
        let control = if action == "cancel" {
            Control::Cancel
        } else {
            Control::Chrome
        };
        signal(PENDING.lock().unwrap().as_ref(), attempt, control)?;
        return Ok(Value::Null);
    }
    let _lock = MANAGE.lock().await;
    let mut keys = ids()?;
    match action.as_str() {
        "state" => (),
        "import" => {
            if !keys.is_empty() {
                return Err("connected".into());
            }
            let Some(path) = picker::pick(
                Pick::File {
                    name: "Google OAuth Desktop client",
                    exts: &["json"],
                    dir: None,
                },
                &window,
            )
            .await
            else {
                return summary();
            };
            let app = tauri::async_runtime::spawn_blocking(move || {
                let mut bytes = String::new();
                std::fs::File::open(path)
                    .and_then(|f| f.take(65537).read_to_string(&mut bytes))
                    .map_err(|_| "desktop")?;
                if bytes.len() > 65536 {
                    return Err("desktop".to_owned());
                }
                parse_app(&bytes)
            })
            .await
            .map_err(|_| "desktop")??;
            store(APP, &app)?;
        }
        "forget" => {
            if !keys.is_empty() {
                return Err("connected".into());
            }
            save_grant(APP, None)?;
        }
        "connect" | "connect-chrome" => {
            let app = desktop()?;
            let browser = if action == "connect-chrome" {
                SignInBrowser::Chrome
            } else {
                SignInBrowser::Default
            };
            let enable = modify.unwrap_or_default();
            let upgrade = enable || reading.unwrap_or_default();
            if upgrade && !keys.contains(&key) {
                return Err("account".into());
            }
            let previous = account(&key).ok();
            let write = enable || previous.as_ref().is_some_and(|a| a.modify && a.auto_read);
            let read = upgrade || write || previous.as_ref().is_some_and(|a| a.reading);
            let (login, mut record) = sign_in(&app, attempt, browser, read, write).await?;
            record.auto_read = write;
            let id = key_of(&record.email);
            if !key.is_empty() && key != id {
                return Err("account".into());
            }
            // Selecting a connected inbox via Add account must not downgrade its grant.
            if !read && keys.contains(&id) && account(&id).is_ok_and(|a| a.reading) {
                return Err("duplicate".into());
            }
            let mut cache = CACHE.lock().await;
            store(&slot(&id), &record)?;
            if !keys.contains(&id) {
                keys.push(id.clone());
                if let Err(e) = store(INDEX, &keys) {
                    save_grant(&slot(&id), None)?;
                    return Err(e);
                }
            }
            cache.insert(id, login);
        }
        "auto-on" | "auto-off" if keys.contains(&key) => {
            let _lock = CACHE.lock().await;
            let mut a = account(&key)?;
            if !a.modify || !a.reading || key_of(&a.email) != key {
                return Err("modify-access".into());
            }
            a.auto_read = action == "auto-on";
            store(&slot(&key), &a)?;
        }
        "disconnect" if keys.contains(&key) => {
            let mut cache = CACHE.lock().await;
            save_grant(&slot(&key), None)?;
            cache.remove(&key);
            keys.retain(|id| id != &key);
            if keys.is_empty() {
                save_grant(INDEX, None)?
            } else {
                store(INDEX, &keys)?
            }
        }
        _ => return Err("request".into()),
    }
    summary()
}

async fn access(key: &str, force: bool) -> Result<String, String> {
    let mut cache = CACHE.lock().await;
    if !force {
        if let Some(s) = cache.get(key).filter(|s| s.until > Instant::now()) {
            return Ok(s.access.clone());
        }
    }
    let mut a = account(key)?;
    let app = desktop()?;
    let v = token(
        true,
        &[
            ("client_id", &app.client_id),
            ("client_secret", &app.client_secret),
            ("refresh_token", &a.refresh),
            ("grant_type", "refresh_token"),
        ],
    )
    .await
    .map_err(|e| {
        if e == "request" {
            "permission".to_owned()
        } else {
            e
        }
    })?;
    let s = session(&v)?;
    if let Ok(next) = field(&v, "refresh_token") {
        a.refresh = next.into();
        store(&slot(key), &a)?;
    }
    let result = s.access.clone();
    cache.insert(key.into(), s);
    Ok(result)
}

fn message_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
fn parse_message(v: &Value) -> Result<Message, String> {
    let id = field(v, "id")?;
    let thread = field(v, "threadId")?;
    if !message_id(id) || !message_id(thread) {
        return Err("response".into());
    }
    let headers = v["payload"]["headers"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let header = |key: &str| -> String {
        headers
            .iter()
            .find(|h| {
                h["name"]
                    .as_str()
                    .is_some_and(|n| n.eq_ignore_ascii_case(key))
            })
            .and_then(|h| h["value"].as_str())
            .unwrap_or_default()
            .chars()
            .filter(|c| {
                !c.is_control() && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
            })
            .take(320)
            .collect()
    };
    let at = v["internalDate"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .filter(|n| *n < 8_640_000_000_000_000u64)
        .unwrap_or(0);
    Ok(Message {
        id: id.into(),
        thread: thread.into(),
        sender: header("From"),
        subject: header("Subject"),
        at,
    })
}
fn list_request(api: &Client, access: &str, recent: bool) -> reqwest::RequestBuilder {
    // With fields=messages(id) Gmail returns HTTP 204 for an empty page.
    // Request the estimate too so an empty inbox still has a JSON response.
    let unread = if recent { "" } else { "&labelIds=UNREAD" };
    api.get(format!(
        "{GMAIL}/messages?labelIds=INBOX{unread}&maxResults={LIMIT}&fields=messages(id),resultSizeEstimate"
    ))
    .bearer_auth(access)
}
fn message_ids(list: &Value) -> Result<Vec<&str>, String> {
    if !list.is_object() || (list.get("messages").is_some() && !list["messages"].is_array()) {
        return Err("response".into());
    }
    list["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .take(LIMIT)
        .map(|row| {
            let id = field(row, "id")?;
            if !message_id(id) {
                return Err("response".into());
            }
            Ok(id)
        })
        .collect()
}
async fn message(api: &Client, access: &str, id: &str) -> Result<Option<Message>, String> {
    let req=api.get(format!("{GMAIL}/messages/{id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&fields=id,threadId,internalDate,payload(headers)")).bearer_auth(access);
    let v = request(req).await?;
    parse_message(&v).map(Some)
}
#[tauri::command]
pub async fn gmail_inbox(
    window: tauri::WebviewWindow,
    key: String,
    history: String,
    known: Vec<String>,
    recent: Option<bool>,
) -> Result<Value, String> {
    if window.label() != "notch" || !valid_key(&key) || known.len() > LIMIT {
        return Err("request".into());
    }
    let api = http()?;
    let mut auth = access(&key, false).await?;
    let user = match request(profile(&api, &auth)).await {
        Err(e) if e == "permission" => {
            auth = access(&key, true).await?;
            request(profile(&api, &auth)).await?
        }
        r => r?,
    };
    if key_of(field(&user, "emailAddress")?) != key {
        return Err("account".into());
    }
    let revision = field(&user, "historyId")?;
    let recent = recent.unwrap_or(false);
    if !recent && revision == history {
        return Ok(Value::Null);
    }
    let (unread, list) = if recent {
        // Only a selected inbox's Recent view requests already-read headers.
        // This response is separate from the unread poll and its badge.
        (0, request(list_request(&api, &auth, true)).await?)
    } else {
        let (label, list) = tokio::try_join!(
            request(
                api.get(format!("{GMAIL}/labels/INBOX?fields=id,messagesUnread"))
                    .bearer_auth(&auth)
            ),
            request(list_request(&api, &auth, false))
        )?;
        if label["id"] != "INBOX" {
            return Err("response".into());
        }
        (label["messagesUnread"].as_u64().unwrap_or(0), list)
    };
    let ids = message_ids(&list)?;
    if unread > 0 && ids.is_empty() {
        return Err("response".into());
    }
    // Existing message headers are immutable. Request only new ids, with at most three reads in flight.
    let need: Vec<_> = ids
        .iter()
        .copied()
        .filter(|id| !known.iter().any(|s| s == id))
        .collect();
    let mut items = vec![];
    for chunk in need.chunks(3) {
        let read = |i: usize| {
            let api = &api;
            let auth = &auth;
            async move {
                if let Some(id) = chunk.get(i) {
                    message(api, auth, id).await
                } else {
                    Ok(None)
                }
            }
        };
        let (a, b, c) = tokio::try_join!(read(0), read(1), read(2))?;
        items.extend([a, b, c].into_iter().flatten());
    }
    if recent {
        return Ok(json!({"items":items}));
    }
    Ok(json!({"history":revision,"unread":unread,"ids":ids,"items":items}))
}

// Only the last explicitly opened message can be marked. A slow response to an
// earlier click must not replace the current selection.
#[derive(Default)]
struct Selection {
    serial: u64,
    opened: Option<(String, String)>,
}
static SELECTED: LazyLock<std::sync::Mutex<Selection>> = LazyLock::new(Default::default);

fn unread(v: &Value, id: &str) -> Result<bool, String> {
    if field(v, "id")? != id {
        return Err("response".into());
    }
    let labels = v["labelIds"].as_array().ok_or("response")?;
    if !labels.iter().all(Value::is_string) {
        return Err("response".into());
    }
    Ok(labels.iter().any(|label| label == "UNREAD"))
}

#[tauri::command]
pub async fn gmail_body(
    window: tauri::WebviewWindow,
    key: String,
    id: String,
) -> Result<reader::Body, String> {
    if window.label() != "notch" || !valid_key(&key) || !message_id(&id) || !ids()?.contains(&key) {
        return Err("request".into());
    }
    let record = account(&key)?;
    if key_of(&record.email) != key {
        return Err("account".into());
    }
    if !record.reading {
        return Err("read-access".into());
    }
    let serial = {
        let mut selection = SELECTED.lock().unwrap();
        selection.serial += 1;
        selection.opened = None;
        selection.serial
    };
    let api = http()?;
    let load = |auth: String| {
        request(
            api.get(format!(
                "{GMAIL}/messages/{id}?format=full&fields=id,labelIds,payload"
            ))
            .bearer_auth(auth),
        )
    };
    let message = match load(access(&key, false).await?).await {
        Err(e) if e == "permission" => load(access(&key, true).await?).await.map_err(|e| {
            if e == "permission" {
                "read-access".into()
            } else {
                e
            }
        })?,
        other => other?,
    };
    if field(&message, "id")? != id {
        return Err("response".into());
    }
    let mut body = reader::extract(&message["payload"])?;
    body.unread = unread(&message, &id).unwrap_or(false);
    if !account(&key)?.reading {
        return Err("read-access".into());
    }
    if body.unread {
        let mut selection = SELECTED.lock().unwrap();
        if selection.serial == serial {
            selection.opened = Some((key, id));
        }
    }
    Ok(body)
}

fn remove_unread(api: &Client, auth: &str, id: &str) -> reqwest::RequestBuilder {
    api.post(format!("{GMAIL}/messages/{id}/modify?fields=id,labelIds"))
        .bearer_auth(auth)
        .header("Content-Type", "application/json")
        .body(r#"{"removeLabelIds":["UNREAD"]}"#)
}

#[tauri::command]
pub async fn gmail_mark_read(
    window: tauri::WebviewWindow,
    key: String,
    id: String,
) -> Result<(), String> {
    if window.label() != "notch" || !valid_key(&key) || !message_id(&id) {
        return Err("request".into());
    }
    let target = (key, id);
    let (key, id) = (&target.0, &target.1);
    let allowed = || -> Result<(), String> {
        if SELECTED.lock().unwrap().opened.as_ref() != Some(&target) || !ids()?.contains(key) {
            return Err("request".into());
        }
        let record = account(key)?;
        if key_of(&record.email) != *key || !record.reading || !record.modify || !record.auto_read {
            return Err("modify-access".into());
        }
        Ok(())
    };
    allowed()?;
    let api = http()?;
    for force in [false, true] {
        let auth = access(key, force).await?;
        allowed()?;
        match request(remove_unread(&api, &auth, id)).await {
            Err(e) if e == "permission" => continue,
            result => {
                if unread(&result?, id)? {
                    return Err("response".into());
                }
                let mut selection = SELECTED.lock().unwrap();
                if selection.opened.as_ref() == Some(&target) {
                    selection.opened = None;
                }
                return Ok(());
            }
        }
    }
    Err("modify-access".into())
}

fn webmail(email: &str, thread: &str) -> Result<String, String> {
    if !thread.is_empty() && !message_id(thread) {
        return Err("request".into());
    }
    let mut url = Url::parse("https://mail.google.com/mail/").unwrap();
    if !email.is_empty() {
        url.query_pairs_mut().append_pair("authuser", email);
    }
    let route = if thread.is_empty() {
        "inbox".into()
    } else {
        format!("inbox/{thread}")
    };
    url.set_fragment(Some(&route));
    Ok(url.into())
}
#[tauri::command]
pub async fn gmail_open(
    window: tauri::WebviewWindow,
    destination: String,
    key: String,
    thread: String,
    url: Option<String>,
) -> Result<(), String> {
    if window.label() != "notch" {
        return Err("request".into());
    }
    let url = match destination.as_str() {
        "link" => reader::web_url(url.as_deref().unwrap_or_default()).ok_or("invalid-link")?,
        "api" => "https://console.cloud.google.com/apis/library/gmail.googleapis.com".into(),
        "audience" => "https://console.cloud.google.com/auth/audience".into(),
        "clients" => "https://console.cloud.google.com/auth/clients".into(),
        "access" => "https://console.cloud.google.com/auth/scopes".into(),
        "revoke" => "https://myaccount.google.com/connections".into(),
        "mail" => webmail(
            &if key.is_empty() {
                String::new()
            } else {
                account(&key)?.email
            },
            &thread,
        )?,
        _ => return Err("request".into()),
    };
    crate::open_url(&url).map_err(|_| "browser".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires an explicitly selected, connected inbox"]
    async fn connected_inbox_counts() -> Result<(), String> {
        let key = key_of(&std::env::var("CREST_CHECK_INBOX").map_err(|_| "Choose an inbox")?);
        if !ids()?.contains(&key) {
            return Err("No matching inbox".into());
        }
        let api = http()?;
        let auth = access(&key, false).await?;
        let user = request(profile(&api, &auth)).await?;
        if key_of(field(&user, "emailAddress")?) != key {
            return Err("account".into());
        }
        let label = request(
            api.get(format!(
                "{GMAIL}/labels/INBOX?fields=id,messagesUnread,messagesTotal"
            ))
            .bearer_auth(&auth),
        )
        .await?;
        for recent in [false, true] {
            let list = request(list_request(&api, &auth, recent)).await?;
            let count = message_ids(&list)?.len();
            let total = label[if recent {
                "messagesTotal"
            } else {
                "messagesUnread"
            }]
            .as_u64()
            .unwrap_or(0);
            println!("Recent={recent}, total={total}, sample size={count}");
            assert_eq!(count > 0, total > 0);
        }
        Ok(())
    }
    #[test]
    fn reader_requires_opt_in_and_the_requested_scope() {
        let old: Account =
            serde_json::from_value(json!({"email":"user@example.org", "refresh":"fixture"}))
                .unwrap();
        assert!(!old.reading);
        assert!(!old.modify && !old.auto_read);
        assert!(!allows_scope(&json!({"scope":READ}), MODIFY));
        assert!(!allows_scope(
            &json!({"scope":format!("{MODIFY}.other")}),
            MODIFY
        ));
        assert!(allows_scope(
            &json!({"scope":format!("{SCOPE} {MODIFY}")}),
            MODIFY
        ));
        assert!(allows_reading(&json!({"scope":MODIFY})));
        assert!(!allows_reading(&json!({"scope":SCOPE})));
        assert!(!allows_reading(&json!({"scope":format!("{READ}.other")})));
        assert!(allows_reading(&json!({"scope":format!("{SCOPE} {READ}")})));
        assert!(allows_reading(&json!({})));
    }
    #[tokio::test]
    async fn retry_drops_previous_listener_and_cancel_ends_wait() {
        use tokio::net::TcpListener;
        let (control, commands) = mpsc::channel(2);
        let pending = Pending {
            id: "current".to_owned(),
            control,
        };
        assert!(signal(Some(&pending), "old", Control::Cancel).is_err());
        let (tx, mut rx) = mpsc::unbounded_channel();
        let task = tokio::spawn(interruptible(
            SignInBrowser::Default,
            commands,
            move |browser| {
                let tx = tx.clone();
                async move {
                    let socket = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
                    tx.send((browser, socket.local_addr().unwrap())).unwrap();
                    let _ = socket.accept().await;
                    Ok(())
                }
            },
        ));
        let (first, port) = rx.recv().await.unwrap();
        assert!(first == SignInBrowser::Default);
        signal(Some(&pending), "current", Control::Chrome).unwrap();
        let (next, retry) = rx.recv().await.unwrap();
        assert!(next == SignInBrowser::Chrome);
        if retry != port {
            assert!(TcpListener::bind(port).await.is_ok());
        }
        signal(Some(&pending), "current", Control::Cancel).unwrap();
        assert_eq!(task.await.unwrap(), Err("stopped".into()));
        assert!(TcpListener::bind(retry).await.is_ok());
        assert!(signal(Some(&pending), "current", Control::Chrome).is_err());
    }

    #[tokio::test]
    async fn cancelled_before_launch_and_successful_sign_in() {
        let (control, commands) = mpsc::channel(1);
        control.try_send(Control::Cancel).unwrap();
        let result = interruptible(SignInBrowser::Default, commands, |_| async {
            panic!("cancelled request launched");
            #[allow(unreachable_code)]
            Ok(())
        })
        .await;
        assert_eq!(result, Err("stopped".into()));
        let (_control, commands) = mpsc::channel(1);
        let ok = interruptible(SignInBrowser::Chrome, commands, |browser| async move {
            Ok(browser == SignInBrowser::Chrome)
        })
        .await;
        assert_eq!(ok, Ok(true));
    }

    #[test]
    fn mark_read_is_one_message_and_only_removes_unread() {
        let req = remove_unread(&http().unwrap(), "fixture", "a17")
            .build()
            .unwrap();
        assert_eq!(req.method(), reqwest::Method::POST);
        assert_eq!(
            req.url().as_str(),
            format!("{GMAIL}/messages/a17/modify?fields=id,labelIds")
        );
        let body: Value = serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body, json!({"removeLabelIds":["UNREAD"]}));
        assert!(unread(&json!({"id":"a17","labelIds":["INBOX","UNREAD"]}), "a17").unwrap());
        assert!(!unread(&json!({"id":"a17","labelIds":["INBOX"]}), "a17").unwrap());
        assert!(unread(&json!({"id":"a17","labelIds":[]}), "b32").is_err());
        assert!(unread(&json!({"id":"a17"}), "a17").is_err());
        assert!(unread(&json!({"id":"a17","labelIds":[null]}), "a17").is_err());
    }

    #[test]
    fn only_desktop_json() {
        let ok = json!({"installed":{"client_id":"12345-example.apps.googleusercontent.com","client_secret":"fixture","token_uri":"https://example.org"}});
        assert!(parse_app(&ok.to_string()).is_ok());
        assert!(parse_app(&json!({"web":ok["installed"]}).to_string()).is_err());
        assert!(
            parse_app(r#"{"installed":{"client_id":"other","client_secret":"fixture"}}"#).is_err()
        );
        assert_eq!(key_of("Test@Example.org"), key_of("test@example.org"));
        assert_ne!(key_of("a@example.org"), key_of("b@example.org"));
        assert!(!valid_key("../google"));
    }
    #[test]
    fn no_body_or_query_scope() {
        let req = list_request(&http().unwrap(), "fixture", false)
            .build()
            .unwrap();
        let pairs: Vec<_> = req.url().query_pairs().collect();
        assert_eq!(
            pairs
                .iter()
                .filter(|(k, _)| k == "labelIds")
                .map(|(_, v)| v.as_ref())
                .collect::<Vec<_>>(),
            ["INBOX", "UNREAD"]
        );
        assert!(pairs.iter().all(|(k, _)| k != "q"));
        assert!(pairs
            .iter()
            .any(|(k, v)| k == "fields" && v.contains("resultSizeEstimate")));
        let m=parse_message(&json!({"id":"123","threadId":"456","internalDate":"12","snippet":"private","payload":{"headers":[{"name":"from","value":"A\r\nB"},{"name":"SUBJECT","value":"Hello"}],"body":{"data":"private"}}})).unwrap();
        assert_eq!(
            (m.sender.as_str(), m.subject.as_str(), m.at),
            ("AB", "Hello", 12)
        );
        assert!(!serde_json::to_string(&m).unwrap().contains("private"));
        assert!(webmail("me@example.org", "../bad").is_err());
        let url = webmail("me+one@example.org", "123").unwrap();
        assert_eq!(
            url,
            "https://mail.google.com/mail/?authuser=me%2Bone%40example.org#inbox/123"
        );
    }

    #[test]
    fn zero_unread_and_recent_stay_distinct() {
        assert!(message_ids(&json!({"resultSizeEstimate":0}))
            .unwrap()
            .is_empty());
        assert_eq!(
            message_ids(&json!({"messages":[{"id":"a"}]})).unwrap(),
            ["a"]
        );
        assert!(message_ids(&json!({"messages":[{"id":"../x"}]})).is_err());
        let req = list_request(&http().unwrap(), "fixture", true)
            .build()
            .unwrap();
        assert!(req.url().as_str().contains("labelIds=INBOX"));
        assert!(!req.url().as_str().contains("UNREAD"));
    }
}
