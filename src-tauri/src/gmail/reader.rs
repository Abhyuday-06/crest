//! Convert a Gmail MIME tree into text and bounded, validated web links.
//! Never send raw markup, images, scripts or attachments to the webview.
use base64::{
    engine::general_purpose::{URL_SAFE, URL_SAFE_NO_PAD},
    Engine,
};
use html5ever::tokenizer::{
    BufferQueue, CharacterTokens, StartTag, TagToken, Token, TokenSink, TokenSinkResult, Tokenizer,
};
use serde::Serialize;
use serde_json::Value;
use std::cell::RefCell;

const MAX_PART: usize = 1_048_576;
const DISPLAY_CHARS: usize = 100_000;
const MAX_LINKS: usize = 256;

#[derive(Debug, Serialize)]
struct Link {
    // Byte offsets until final cleanup. The WebView uses UTF-16 offsets.
    start: usize,
    end: usize,
    href: String,
}

pub(super) fn web_url(s: &str) -> Option<String> {
    let s = s.trim();
    if s.len() > 8192
        || s.chars().any(|c| {
            c.is_control() || matches!(c,'\\'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
    {
        return None;
    }
    let (scheme, _) = s.split_once("://")?;
    if !scheme.eq_ignore_ascii_case("https") && !scheme.eq_ignore_ascii_case("http") {
        return None;
    }
    let url = reqwest::Url::parse(s).ok()?;
    (url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.as_str().len() <= 8192)
        .then(|| url.to_string())
}

#[derive(Default)]
struct Fragment {
    out: String,
    links: Vec<Link>,
}
impl Fragment {
    fn append(&mut self, other: Self) {
        let text = other.out.trim();
        if text.is_empty() {
            return;
        }
        if !self.out.is_empty() {
            self.out.push_str("\n\n");
        }
        let offset = self.out.len();
        let pad = other.out.len() - other.out.trim_start().len();
        self.out.push_str(text);
        for mut link in other.links.into_iter().take(MAX_LINKS - self.links.len()) {
            link.start = offset + link.start.saturating_sub(pad).min(text.len());
            link.end = offset + link.end.saturating_sub(pad).min(text.len());
            if link.end > link.start {
                self.links.push(link);
            }
        }
    }
}

#[derive(Debug, Serialize)]
pub(crate) struct Body {
    pub unread: bool,
    pub text: String,
    pub truncated: bool,
    links: Vec<Link>,
}

fn header<'a>(part: &'a Value, name: &str) -> &'a str {
    part["headers"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|h| {
            h["name"]
                .as_str()
                .is_some_and(|s| s.eq_ignore_ascii_case(name))
        })
        .and_then(|h| h["value"].as_str())
        .unwrap_or_default()
}

fn content(part: &Value, depth: u8) -> Result<Fragment, String> {
    let disposition = header(part, "Content-Disposition");
    if depth > 16
        || part["filename"].as_str().is_some_and(|s| !s.is_empty())
        || disposition
            .split(';')
            .next()
            .is_some_and(|s| s.trim().eq_ignore_ascii_case("attachment"))
        || disposition
            .split(';')
            .skip(1)
            .any(|s| s.trim_start().to_ascii_lowercase().starts_with("filename"))
    {
        return Ok(Fragment::default());
    }
    let mime = part["mimeType"]
        .as_str()
        .unwrap_or_default()
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    if mime.starts_with("multipart/") {
        let parts = part["parts"].as_array().ok_or("response")?;
        let mut result = Fragment::default();
        let mut error = None;
        let alternative = mime == "multipart/alternative";
        // Keep plain text unless the alternative has useful labelled links.
        let mut children: Vec<_> = parts.iter().collect();
        if alternative {
            children.sort_by_key(|p| {
                !p["mimeType"]
                    .as_str()
                    .is_some_and(|s| s.eq_ignore_ascii_case("text/plain"))
            });
        }
        for child in children {
            match content(child, depth + 1) {
                Ok(text) if !text.out.trim().is_empty() => {
                    if mime == "multipart/related" || (alternative && !text.links.is_empty()) {
                        return Ok(text);
                    }
                    if alternative && !result.out.is_empty() {
                        continue;
                    }
                    result.append(text);
                    if result.out.len() > MAX_PART {
                        return Err("too-large".into());
                    }
                }
                Err(e) => error = Some(e),
                _ => (),
            }
        }
        if result.out.is_empty() {
            if let Some(e) = error {
                return Err(e);
            }
        }
        return Ok(result);
    }
    if !matches!(mime.as_str(), "text/plain" | "text/html") {
        return Ok(Fragment::default());
    }
    let Some(data) = part["body"]["data"].as_str().filter(|s| !s.is_empty()) else {
        return if part["body"]["attachmentId"].is_string() {
            Err("external-body".into())
        } else {
            Ok(Fragment::default())
        };
    };
    if data.len() > MAX_PART * 4 / 3 + 4 {
        return Err("too-large".into());
    }
    let bytes = if data.ends_with('=') {
        URL_SAFE
    } else {
        URL_SAFE_NO_PAD
    }
    .decode(data)
    .map_err(|_| "response")?;
    if bytes.len() > MAX_PART {
        return Err("too-large".into());
    }
    let charset = header(part, "Content-Type")
        .split(';')
        .skip(1)
        .find_map(|item| {
            let (key, label) = item.split_once('=')?;
            if !key.trim().eq_ignore_ascii_case("charset") {
                return None;
            }
            encoding_rs::Encoding::for_label(label.trim().trim_matches(['"', '\'']).as_bytes())
        })
        .unwrap_or(encoding_rs::UTF_8);
    let (text, _, _) = charset.decode(&bytes);
    Ok(if mime == "text/html" {
        html_text(&text)
    } else {
        Fragment {
            out: text.replace("\r\n", "\n").replace('\r', "\n"),
            ..Default::default()
        }
    })
}

#[derive(Default)]
struct Text {
    out: String,
    links: Vec<Link>,
    anchor: Option<(usize, String)>,
    suppress: Option<String>,
    space: bool,
    pre: bool,
}
impl Text {
    fn finish_anchor(&mut self) {
        let Some((start, href)) = self.anchor.take() else {
            return;
        };
        let label = &self.out[start..];
        let left = start + label.len() - label.trim_start().len();
        let end = start + label.trim_end().len();
        if left < end && self.links.len() < MAX_LINKS {
            self.links.push(Link {
                start: left,
                end,
                href,
            });
        }
    }
    fn line(&mut self) {
        if !self.out.is_empty() && !self.out.ends_with('\n') {
            self.out.push('\n');
        }
        self.space = false;
    }
}
#[derive(Default)]
struct Sink(RefCell<Text>);
impl TokenSink for Sink {
    type Handle = ();
    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let mut state = self.0.borrow_mut();
        match token {
            TagToken(tag) => {
                let name = tag.name.as_ref();
                let start = tag.kind == StartTag;
                if let Some(hidden) = state.suppress.as_deref() {
                    if !start && hidden == name {
                        state.suppress = None;
                    }
                } else if start
                    && matches!(
                        name,
                        "head"
                            | "style"
                            | "script"
                            | "title"
                            | "template"
                            | "noscript"
                            | "svg"
                            | "iframe"
                            | "object"
                    )
                {
                    state.suppress = Some(name.to_owned());
                } else {
                    match name {
                        "a" => {
                            state.finish_anchor();
                            if start && state.links.len() < MAX_LINKS {
                                if let Some(url) = tag
                                    .attrs
                                    .iter()
                                    .find(|a| a.name.local.as_ref() == "href")
                                    .and_then(|a| web_url(&a.value))
                                {
                                    state.anchor = Some((state.out.len(), url));
                                }
                            }
                        }
                        "img" if start && state.anchor.is_some() => {
                            // Keep the label of an image-only link, never its source.
                            if let Some(alt) =
                                tag.attrs.iter().find(|a| a.name.local.as_ref() == "alt")
                            {
                                state.out.extend(alt.value.chars().take(240));
                            }
                        }
                        "pre" => {
                            state.pre = start;
                            state.line();
                        }
                        "br" | "div" | "p" | "section" | "article" | "blockquote" | "header"
                        | "footer" | "tr" | "hr" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                            state.line()
                        }
                        "li" => {
                            state.line();
                            if start {
                                state.out.push_str("• ");
                            }
                        }
                        "td" | "th" if !start => state.space = true,
                        _ => (),
                    }
                }
            }
            CharacterTokens(value) if state.suppress.is_none() => {
                for c in value.chars() {
                    if c.is_whitespace() && !state.pre {
                        state.space = true;
                        continue;
                    }
                    if state.space && !state.out.is_empty() && !state.out.ends_with(['\n', ' ']) {
                        state.out.push(' ');
                    }
                    state.space = false;
                    state.out.push(c);
                }
            }
            _ => (),
        }
        TokenSinkResult::Continue
    }
}
fn html_text(raw: &str) -> Fragment {
    let input = BufferQueue::default();
    input.push_back(raw.into());
    let tokenizer = Tokenizer::new(Sink::default(), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    let mut state = tokenizer.sink.0.into_inner();
    state.finish_anchor();
    Fragment {
        out: state.out,
        links: state.links,
    }
}

pub(super) fn extract(payload: &Value) -> Result<Body, String> {
    let mut raw = Fragment::default();
    raw.append(content(payload, 0)?);
    let mut text = String::new();
    let mut links = Vec::new();
    let mut pending = raw.links.into_iter().peekable();
    let (mut units, mut count, mut start) = (0, 0, 0);
    let mut truncated = false;
    for (pos, c) in raw.out.char_indices() {
        if pending.peek().is_some_and(|l| l.start == pos) {
            start = units;
        }
        if (c == '\n' || c == '\t' || !c.is_control())
            && !matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        {
            if count == DISPLAY_CHARS {
                truncated = true;
                break;
            }
            text.push(c);
            units += c.len_utf16();
            count += 1;
        }
        if pending.peek().is_some_and(|l| l.end == pos + c.len_utf8()) {
            let link = pending.next().unwrap();
            if start < units {
                links.push(Link {
                    start,
                    end: units,
                    href: link.href,
                });
            }
        }
    }
    if text.trim().is_empty() {
        return Err("no-text".into());
    }
    Ok(Body {
        unread: false,
        text,
        truncated,
        links,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn part(mime: &str, text: &str) -> Value {
        json!({"mimeType":mime, "body":{"data":URL_SAFE_NO_PAD.encode(text)}})
    }

    #[test]
    fn nested_alternatives_and_files() {
        let mut file = part("text/plain", "private file");
        file["filename"] = "note.txt".into();
        let mut disguised = part("text/plain", "second file");
        disguised["headers"] =
            json!([{"name":"content-disposition","value":"Attachment; filename=notes"}]);
        let tree = json!({"mimeType":"multipart/mixed","parts":[file,disguised,
            {"mimeType":"multipart/alternative","parts":[part("text/html","<p>duplicate</p>"),part("text/plain","Hello\r\nworld")]},
            part("image/png","image"),part("text/plain","End")]});
        assert_eq!(extract(&tree).unwrap().text, "Hello\nworld\n\nEnd");
    }
    #[test]
    fn html_is_text_and_never_loads_remote_content() {
        let body = part("text/html", "<head><title>Skip</title></head><p>Hi &amp; bye<br>Next</p><script>alert(1)</script><style>hidden</style><img src='https://tracking.invalid'><a href='javascript:run()'>News</a><li>One</li>");
        assert_eq!(extract(&body).unwrap().text, "Hi & bye\nNext\nNews\n• One");
    }
    #[test]
    fn labels_survive_mime_selection_entities_and_utf16_positions() {
        let rich = part(
            "text/html",
            r#"<p>💌 Hi <a href="https://example.org/a?b=1&amp;c=2"><strong>Open</strong> report</a> now</p>
            <a href="https://example.org/other"><img src="https://tracker.invalid" alt="Agenda"></a>"#,
        );
        let alt = json!({"mimeType":"multipart/alternative","parts":[part("text/plain","Fallback"),rich]});
        let body = extract(
            &json!({"mimeType":"multipart/mixed","parts":[part("text/plain"," Intro "),alt]}),
        )
        .unwrap();
        assert_eq!(body.text, "Intro\n\n💌 Hi Open report now\nAgenda");
        assert_eq!(body.links.len(), 2);
        let units: Vec<_> = body.text.encode_utf16().collect();
        for (link, expected) in body.links.iter().zip(["Open report", "Agenda"]) {
            assert_eq!(
                String::from_utf16(&units[link.start..link.end]).unwrap(),
                expected
            );
        }
        assert_eq!(body.links[0].href, "https://example.org/a?b=1&c=2");
        assert!(!serde_json::to_string(&body).unwrap().contains("tracker"));
    }

    #[test]
    fn only_complete_web_links_are_exposed() {
        for bad in [
            "javascript:alert(1)",
            "//example.org",
            "file:///x",
            "data:text/html,abc",
            "https://user@evil.example",
            "https://a.test/\nfoo",
            "https://a.test/\u{202e}x",
        ] {
            assert!(web_url(bad).is_none());
        }
        assert_eq!(
            web_url("HTTP://EXAMPLE.ORG").unwrap(),
            "http://example.org/"
        );
        let html = format!(
            "{}<a href='https://example.org'>long link</a>",
            "x".repeat(DISPLAY_CHARS - 2)
        );
        let body = extract(&part("text/html", &html)).unwrap();
        assert!(body.truncated && body.links.is_empty());
    }
    #[test]
    fn alternate_charset_padded_and_unpadded_data() {
        let tree = json!({"mimeType":"text/plain","headers":[{"name":"Content-Type","value":"text/plain; charset=\"windows-1252\""}],"body":{"data":URL_SAFE.encode(b"caf\xe9")}});
        assert_eq!(extract(&tree).unwrap().text, "café");
        assert_eq!(
            extract(&part("text/plain", "Hi\u{202e}\u{0000}💌"))
                .unwrap()
                .text,
            "Hi💌"
        );
    }
    #[test]
    fn limited_fallbacks_and_truncation() {
        let external = json!({"mimeType":"text/plain","body":{"attachmentId":"file"}});
        assert_eq!(extract(&external).unwrap_err(), "external-body");
        let mixed = json!({"mimeType":"multipart/alternative","parts":[external, part("text/html","<p>Fallback</p>")]});
        assert_eq!(extract(&mixed).unwrap().text, "Fallback");
        assert_eq!(
            extract(&part("image/png", "binary")).unwrap_err(),
            "no-text"
        );
        assert_eq!(
            extract(&json!({"mimeType":"text/plain","body":{"data":"%"}})).unwrap_err(),
            "response"
        );
        let large = extract(&part("text/plain", &"é".repeat(DISPLAY_CHARS + 1))).unwrap();
        assert!(large.truncated);
        assert_eq!(large.text.chars().count(), DISPLAY_CHARS);
        assert_eq!(
            extract(&part("text/plain", &"x".repeat(MAX_PART + 1))).unwrap_err(),
            "too-large"
        );
    }
}
