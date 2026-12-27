// Shared by the publisher build and the optional local import. Ignore endpoints in the file.
use serde::{Deserialize, Serialize};
#[derive(Deserialize, Serialize)]
pub(crate) struct Desktop {
    pub(crate) client_id: String,
    pub(crate) client_secret: String,
}

pub(crate) fn parse_app(raw: &str) -> Result<Desktop, String> {
    #[derive(Deserialize)]
    struct File {
        installed: Desktop,
    }
    let app = serde_json::from_str::<File>(raw.trim_start_matches('\u{feff}'))
        .map_err(|_| "desktop")?
        .installed;
    if app.client_secret.contains(char::is_control)
        || !(30..=220).contains(&app.client_id.len())
        || !app.client_id.ends_with(".apps.googleusercontent.com")
        || !app
            .client_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || !(4..=500).contains(&app.client_secret.len())
        || app.client_secret.contains(char::is_whitespace)
    {
        return Err("desktop".into());
    }
    Ok(app)
}
