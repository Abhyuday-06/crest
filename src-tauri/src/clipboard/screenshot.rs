//! Clipboard bitmaps have no original path. Only offer recycling when one recent
//! screenshot has identical pixels. The renderer never supplies a path to delete.
use super::{emit, ClipboardState, Content, Picture, MAX_THUMB_FILE_BYTES};
use crate::capture;
use image::RgbaImage;
use sha2::{Digest, Sha256};
use std::{fs, os::windows::fs::MetadataExt, path::PathBuf, time::UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

#[derive(PartialEq)]
pub(super) struct Origin {
    id: u64,
    when: u64,
    file: Option<PathBuf>,
}

pub(super) fn origin(state: &ClipboardState, id: u64) -> Option<Origin> {
    let entries = state.entries.lock().ok()?;
    let e = entries.iter().find(|e| e.id == id)?;
    let file = match &e.content {
        Content::Image(_) => None,
        Content::Files(paths) if paths.len() == 1 => Some(paths[0].clone()),
        _ => return None,
    };
    Some(Origin {
        id,
        when: e.captured_at,
        file,
    })
}

#[derive(serde::Serialize)]
pub(crate) struct Target {
    name: String,
    token: String,
    path: String,
    #[serde(skip)]
    stamp: (u64, u64, u64),
}

pub(super) fn lookup(app: &AppHandle, item: &Origin, pixels: &RgbaImage) -> Option<Target> {
    let roots = [
        capture::screenshot_folder(false),
        capture::old_screenshots_dir(app),
    ];
    find(roots.into_iter().flatten(), item, pixels)
}

fn find(
    roots: impl IntoIterator<Item = PathBuf>,
    item: &Origin,
    pixels: &RgbaImage,
) -> Option<Target> {
    let mut result = None;
    let mut remaining = 12usize;
    for root in roots {
        if item
            .file
            .as_ref()
            .is_some_and(|p| p.parent() != Some(root.as_path()))
        {
            continue;
        }
        let Ok(dir) = fs::symlink_metadata(&root) else {
            continue;
        };
        if !dir.is_dir() || dir.file_attributes() & 0x400 != 0 || !root.is_absolute() {
            continue;
        }
        // On Windows DirEntry already carries the metadata for this enumeration.
        // A large screenshot library shouldn't require opening every file.
        let paths: Box<dyn Iterator<Item = Option<(PathBuf, fs::Metadata)>>> = match &item.file {
            Some(file) => Box::new(std::iter::once(Some((
                file.clone(),
                fs::symlink_metadata(file).ok()?,
            )))),
            None => Box::new(fs::read_dir(root).ok()?.map(|e| {
                let entry = e.ok()?;
                Some((entry.path(), entry.metadata().ok()?))
            })),
        };
        for entry in paths {
            let (file, meta) = entry?;
            if !file
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
            {
                continue;
            }
            // Never follow reparse points or hydrate offline files.
            if !meta.is_file()
                || meta.file_attributes() & (0x400 | 0x1000) != 0
                || meta.len() > MAX_THUMB_FILE_BYTES
            {
                continue;
            }
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            if item.file.is_none() && (modified.as_millis() as u64).abs_diff(item.when) > 15_000 {
                continue;
            }
            remaining = remaining.checked_sub(1)?;
            if image::image_dimensions(&file).ok() != Some(pixels.dimensions()) {
                continue;
            }
            let bytes = fs::read(&file).ok()?;
            let actual = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
                .ok()?
                .into_rgba8();
            if actual != *pixels {
                continue;
            }
            if result.is_some() {
                return None;
            }
            let path = file.to_str()?.to_owned();
            let mut hash = Sha256::new();
            hash.update(item.id.to_le_bytes());
            hash.update(item.when.to_le_bytes());
            hash.update(meta.creation_time().to_le_bytes());
            hash.update(meta.last_write_time().to_le_bytes());
            hash.update(path.as_bytes());
            hash.update(&bytes);
            result = Some(Target {
                name: file.file_name()?.to_str()?.to_owned(),
                token: format!("{:x}", hash.finalize()),
                path,
                stamp: (meta.creation_time(), meta.last_write_time(), meta.len()),
            });
        }
    }
    result
}

#[tauri::command]
pub async fn clipboard_recycle_shot(
    id: u64,
    token: String,
    app: AppHandle,
    state: State<'_, ClipboardState>,
) -> Result<String, String> {
    let item = origin(&state, id).ok_or("changed")?;
    let source = Picture::of(&state, id).ok_or("changed")?;
    let path = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let target = lookup(&app, &item, &source.rgba().ok_or("changed")?).ok_or("changed")?;
        let current = app.state::<ClipboardState>();
        if token != target.token || origin(&current, id).as_ref() != Some(&item) {
            return Err("changed".into());
        }
        let meta = fs::symlink_metadata(&target.path).map_err(|_| "changed")?;
        if !meta.is_file()
            || meta.file_attributes() & 0x400 != 0
            || (meta.creation_time(), meta.last_write_time(), meta.len()) != target.stamp
        {
            return Err("changed".into());
        }
        capture::recycle_capture(&target.path)?;
        current
            .entries
            .lock()
            .unwrap()
            .retain(|e| e.id != id || e.captured_at != item.when);
        emit(&app, &current);
        Ok(target.path)
    })
    .await
    .map_err(|_| "delete-failed")??;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_only_one_saved_png_and_binds_confirmation_to_file_and_card() {
        let dir = std::env::temp_dir().join(format!(
            "crest-shot-{}-{}",
            std::process::id(),
            crate::now_ms()
        ));
        fs::create_dir(&dir).unwrap();
        let a = dir.join("A.png");
        let b = dir.join("B.PNG");
        let pixels = RgbaImage::from_pixel(2, 3, image::Rgba([12, 13, 14, 255]));
        pixels.save(&a).unwrap();
        let mut item = Origin {
            id: 7,
            when: crate::now_ms(),
            file: None,
        };
        let search = |i: &Origin| find([dir.clone()], i, &pixels);
        let first = search(&item).unwrap();
        assert_eq!(first.name, "A.png");
        assert_eq!(first.token, search(&item).unwrap().token);
        item.id += 1;
        assert_ne!(first.token, search(&item).unwrap().token);
        item.when += 30_000;
        assert!(search(&item).is_none());
        item.when -= 30_000;
        fs::copy(&a, &b).unwrap();
        assert!(search(&item).is_none());
        item.file = Some(b.clone());
        assert_eq!(search(&item).unwrap().name, "B.PNG");
        assert!(find([dir.join("other")], &item, &pixels).is_none());
        RgbaImage::new(2, 3).save(&b).unwrap();
        assert!(search(&item).is_none());
        fs::remove_file(&a).unwrap();
        fs::remove_file(&b).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
