//! Optional Microsoft To Do bridge. Microsoft's signed Graph PowerShell SDK owns authentication.
//! Task data goes through child stdin/stdout only, never PowerShell source, arguments or logs.
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use tokio::sync::Mutex;
static GATE: Mutex<()> = Mutex::const_new(());
const START: &str = r#"$modulePath=Join-Path $env:LOCALAPPDATA 'io.github.abhyuday06.crest\Graph\2.42.0\Microsoft.Graph.Authentication.psd1'
"#;
const CONNECT: &str = r#"
$ErrorActionPreference='Stop'
$host.UI.RawUI.WindowTitle='Crest | Microsoft To Do'
Write-Host 'Sign in with your personal Microsoft account to connect To Do to Crest.'
try {
  Import-Module -Name $modulePath
  Connect-MgGraph -TenantId consumers -Scopes Tasks.ReadWrite -ContextScope CurrentUser -NoWelcome | Out-Null
  exit 0
} catch { exit 1 }
"#;
fn valid_id(id: &Value) -> bool {
    id.as_str().is_some_and(|s| {
        !s.is_empty()
            && s.len() <= 2048
            && !matches!(s, "." | "..")
            && !s.chars().any(char::is_control)
    })
}
fn cursor(url: &str) -> bool {
    let Ok(u) = reqwest::Url::parse(url) else {
        return false;
    };
    let path = u.path().split('/').collect::<Vec<_>>();
    url.len() < 16384
        && u.scheme() == "https"
        && u.host_str() == Some("graph.microsoft.com")
        && u.port().is_none()
        && u.username().is_empty()
        && u.password().is_none()
        && u.fragment().is_none()
        && matches!(
            path.as_slice(),
            ["", "v1.0", "me", "todo", "lists", _, "tasks", "delta"]
                | ["", "v1.0", "users", _, "todo", "lists", _, "tasks", "delta"]
        )
}
fn write_valid(op: &Value) -> bool {
    if !valid_id(&op["list"]) || !valid_id(&op["key"]) {
        return false;
    }
    if let Some(tag) = op["etag"].as_str() {
        if tag.len() > 2048 || tag.chars().any(char::is_control) || tag == "*" {
            return false;
        }
    }
    let create = op["method"] == "POST";
    if create && !op["id"].is_null() || !create && !valid_id(&op["id"]) {
        return false;
    }
    if op["method"] == "DELETE" {
        return op["body"].is_null();
    }
    if !create && op["method"] != "PATCH" {
        return false;
    }
    let Some(body) = op["body"].as_object() else {
        return false;
    };
    !body.is_empty()
        && (!create || body.contains_key("title"))
        && body.iter().all(|(k, v)| match k.as_str() {
            "title" => v
                .as_str()
                .is_some_and(|t| !t.trim().is_empty() && t.len() <= 4096),
            "importance" => matches!(v.as_str(), Some("high" | "normal")),
            "status" => matches!(v.as_str(), Some("completed" | "notStarted")),
            "isReminderOn" => v.is_boolean(),
            "reminderDateTime" | "dueDateTime" => {
                v.is_null()
                    || (v["timeZone"] == "UTC"
                        && v["dateTime"].as_str().is_some_and(|s| s.len() <= 40)
                        && v.as_object().is_some_and(|x| x.len() == 2))
            }
            "linkedResources" => {
                create
                    && v.as_array().is_some_and(|a| {
                        a.len() == 1
                            && a[0]["applicationName"] == "Crest"
                            && a[0]["externalId"] == op["key"]
                            && a[0].as_object().is_some_and(|x| x.len() == 2)
                    })
            }
            _ => false,
        })
}
fn valid(input: &Value) -> bool {
    if matches!(input["action"].as_str(), Some("lists" | "login")) {
        return true;
    }
    if !valid_id(&input["account"]) {
        return false;
    }
    match input["action"].as_str() {
        Some("pull") => input["lists"].as_array().is_some_and(|a| {
            !a.is_empty()
                && a.len() <= 50
                && a.iter().all(|v| {
                    valid_id(&v["id"])
                        && (v["cursor"].is_null() || v["cursor"].as_str().is_some_and(cursor))
                })
        }),
        Some("write") => input["operations"]
            .as_array()
            .is_some_and(|a| !a.is_empty() && a.len() <= 25 && a.iter().all(write_valid)),
        _ => false,
    }
}
fn powershell() -> Result<Command, String> {
    let root = std::env::var_os("SystemRoot").ok_or("windows")?;
    let mut cmd = Command::new(
        std::path::PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
    );
    cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
    Ok(cmd)
}
fn run(mut input: Value) -> Result<Value, String> {
    let home = std::env::var_os("LOCALAPPDATA").ok_or("module")?;
    if !std::path::PathBuf::from(home)
        .join(r"io.github.abhyuday06.crest\Graph\2.42.0\Microsoft.Graph.Authentication.psd1")
        .is_file()
    {
        return Err("module".into());
    }
    if input["action"] == "login" {
        // Only a user's sign-in click gets a console window, required for the Windows account picker.
        let status = powershell()?
            .arg(format!("{START}{CONNECT}"))
            .creation_flags(0x10)
            .status()
            .map_err(|_| "permission")?;
        if !status.success() {
            return Err("permission".into());
        }
        input = json!({"action":"lists"});
    }
    let data = serde_json::to_vec(&input).map_err(|_| "request")?;
    if data.len() > 1024 * 1024 {
        return Err("too-large".into());
    }
    let mut child = powershell()?
        .arg(format!("{START}{}", include_str!("todo_graph.ps1")))
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "module")?;
    let mut stdin = child.stdin.take().ok_or("module")?;
    let stdout = child.stdout.take().ok_or("module")?;
    std::thread::spawn(move || {
        let _ = stdin.write_all(&data);
    });
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        stdout
            .take(16 * 1024 * 1024 + 1)
            .read_to_end(&mut buf)
            .map(|_| buf)
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(code)) if code.success() => break,
            Ok(Some(_)) => return Err("module".into()),
            Ok(None) if start.elapsed() < Duration::from_secs(110) => {
                std::thread::sleep(Duration::from_millis(75))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("offline".into());
            }
        }
    }
    let bytes = reader
        .join()
        .map_err(|_| "offline")?
        .map_err(|_| "offline")?;
    if bytes.len() > 16 * 1024 * 1024 {
        return Err("too-large".into());
    }
    let result: Value = serde_json::from_slice(&bytes).map_err(|_| "response")?;
    if let Some(reason) = result["error"].as_str() {
        return Err(reason.to_string());
    }
    Ok(result)
}
#[tauri::command]
pub async fn todo_graph(window: tauri::WebviewWindow, input: Value) -> Result<Value, String> {
    if window.label() != "notch" || !valid(&input) {
        return Err("request".into());
    }
    let _lock = GATE.lock().await;
    tauri::async_runtime::spawn_blocking(move || run(input))
        .await
        .map_err(|_| "offline")?
}
/// Only the explicit setup run reports aggregate counts. No list names or task contents.
#[tauri::command]
pub fn todo_setup_result(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    lists: usize,
    tasks: usize,
    ok: bool,
    pending: usize,
) {
    if window.label() == "notch" && std::env::args().nth(1).as_deref() == Some("--setup-todo") {
        if let Ok(folder) = crate::portable::local_data_dir(&app) {
            let _ = std::fs::write(
                folder.join("todo-result.txt"),
                format!(
                    "{} ok={ok} lists={lists} tasks={tasks} pending={pending}",
                    std::process::id()
                ),
            );
        }
    }
}

#[test]
fn delta_is_only_the_tasks_endpoint() {
    let url = "https://graph.microsoft.com/v1.0/me/todo/lists/Qg==/tasks/delta?$deltatoken=xyz";
    assert!(cursor(url));
    for bad in [
        url.replace("https:", "http:"),
        url.replace("graph.microsoft.com", "example.org"),
        url.replace("delta", "delete"),
        url.replace("/todo/", "/mail/"),
    ] {
        assert!(!cursor(&bad));
    }
}
#[test]
fn write_contract() {
    let mut op = json!({"list":"a","key":"local","id":"b","method":"PATCH","body":{"title":"Work","isReminderOn":false}});
    assert!(write_valid(&op));
    op["body"]["body"] = json!("unrelated");
    assert!(!write_valid(&op));
    op["body"] = Value::Null;
    op["method"] = json!("DELETE");
    assert!(write_valid(&op));
    op["id"] = json!("..");
    assert!(!write_valid(&op));
}

#[test]
#[ignore = "signed in Microsoft Graph PowerShell personal account, read-only"]
fn live_personal_lists() {
    let found = run(json!({"action":"lists"})).unwrap();
    let lists: Vec<_> = found["choices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| json!({"id":v["id"]}))
        .collect();
    assert!(!lists.is_empty());
    let input = json!({"action":"pull","account":found["account"],"lists":lists});
    assert!(valid(&input));
    let response = run(input).unwrap();
    let pages = response["lists"].as_array().unwrap();
    assert_eq!(pages.len(), lists.len());
    let mut total = 0;
    for p in pages {
        if let Some(next) = p["cursor"].as_str() {
            assert!(cursor(next));
        }
        let items = p["items"].as_array().unwrap();
        for v in items {
            assert!(
                v["removed"] == true
                    || v["text"].is_string() && v["done"].is_boolean() && v["starred"].is_boolean()
            );
        }
        total += items.len();
    }
    println!("Read {} lists, {} changes. No writes.", pages.len(), total);
}
