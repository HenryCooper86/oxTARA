use serde::Serialize;
use std::io::{Read, Write};
use std::path::Path;
#[cfg(any(feature = "desktop-tests", test))]
use std::path::{Component, PathBuf};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

pub(crate) const MAX_USER_FILE_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PickedTextFile {
    pub name: String,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PickedBinaryFile {
    pub name: String,
    pub data: Vec<u8>,
}

#[cfg(unix)]
pub(crate) fn sync_parent(parent: &Path) -> Result<(), String> {
    std::fs::File::open(parent)
        .and_then(|dir| dir.sync_all())
        .map_err(|e| format!("cannot sync storage directory: {e}"))
}

#[cfg(not(unix))]
pub(crate) fn sync_parent(_parent: &Path) -> Result<(), String> {
    Ok(())
}

/// Replace a file from a fully-written temporary file in the same directory.
/// Keeping the temporary file beside the destination is what makes the final
/// persist an atomic rename on supported filesystems; syncing both the file and
/// its parent makes the rename durable across a sudden process or power loss.
pub(crate) fn atomic_replace(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "target path has no parent directory".to_string())?;
    std::fs::create_dir_all(parent).map_err(|e| format!("cannot create target directory: {e}"))?;
    let mut temp =
        NamedTempFile::new_in(parent).map_err(|e| format!("cannot create temporary file: {e}"))?;
    temp.write_all(bytes)
        .map_err(|e| format!("cannot write temporary file: {e}"))?;
    temp.as_file()
        .sync_all()
        .map_err(|e| format!("cannot sync temporary file: {e}"))?;
    temp.persist(path)
        .map_err(|e| format!("cannot atomically replace target file: {}", e.error))?;
    sync_parent(parent)
}

pub(crate) fn read_bytes_bounded(path: &Path, max_bytes: Option<u64>) -> Result<Vec<u8>, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("cannot read file: {e}"))?;
    let limit = max_bytes
        .unwrap_or(MAX_USER_FILE_BYTES)
        .min(MAX_USER_FILE_BYTES);
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot read file: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err(format!("File exceeds {} KiB", limit / 1024));
    }
    Ok(bytes)
}

pub(crate) fn read_text_bounded(path: &Path, max_bytes: Option<u64>) -> Result<String, String> {
    let bytes = read_bytes_bounded(path, max_bytes)?;
    String::from_utf8(bytes).map_err(|e| format!("cannot read UTF-8 file: {e}"))
}

#[cfg(any(feature = "desktop-tests", test))]
pub(crate) fn ensure_within_root(root: &Path, target: &Path) -> Result<PathBuf, String> {
    if !target.is_absolute() {
        return Err("target path must be absolute".into());
    }
    for component in target.components() {
        if matches!(component, Component::ParentDir) {
            return Err("target path must not contain parent directory traversal".into());
        }
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("cannot canonicalize root directory: {e}"))?;
    // Walk up until an existing ancestor is found, canonicalize it, and verify containment.
    let mut ancestor = target;
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !ancestor.exists() {
        let name = ancestor
            .file_name()
            .ok_or_else(|| "target path has no existing ancestor".to_string())?;
        tail.push(name.to_os_string());
        ancestor = ancestor
            .parent()
            .ok_or_else(|| "target path has no existing ancestor".to_string())?;
    }
    let mut resolved = ancestor
        .canonicalize()
        .map_err(|e| format!("cannot canonicalize target path: {e}"))?;
    for segment in tail.into_iter().rev() {
        resolved.push(segment);
    }
    if !resolved.starts_with(&canonical_root) {
        return Err("target path is outside the isolated desktop test root".into());
    }
    Ok(resolved)
}

fn file_display_name(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(str::to_string)
        .unwrap_or_else(|| path.display().to_string())
}

// ---------------- Dialog-paired commands (production + desktop tests) ----------------

#[tauri::command(async)]
pub(crate) async fn dialog_save_text_file(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    content: String,
) -> Result<bool, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file().set_file_name(&default_name);
    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(&filter_name, &ext_refs);
    }
    builder.save_file(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(file_path) = rx
        .await
        .map_err(|_| "file save dialog was interrupted".to_string())?
    else {
        return Ok(false);
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("selected save path is unavailable: {e}"))?;
    atomic_replace(&path, content.as_bytes())?;
    Ok(true)
}

#[tauri::command(async)]
pub(crate) async fn dialog_save_binary_file(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    data: Vec<u8>,
) -> Result<bool, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file().set_file_name(&default_name);
    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(&filter_name, &ext_refs);
    }
    builder.save_file(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(file_path) = rx
        .await
        .map_err(|_| "file save dialog was interrupted".to_string())?
    else {
        return Ok(false);
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("selected save path is unavailable: {e}"))?;
    atomic_replace(&path, &data)?;
    Ok(true)
}

#[tauri::command(async)]
pub(crate) async fn dialog_pick_text_file(
    app: AppHandle,
    filter_name: String,
    extensions: Vec<String>,
    max_bytes: Option<u64>,
) -> Result<Option<PickedTextFile>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file();
    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(&filter_name, &ext_refs);
    }
    builder.pick_file(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(file_path) = rx
        .await
        .map_err(|_| "file open dialog was interrupted".to_string())?
    else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("selected file path is unavailable: {e}"))?;
    let text = read_text_bounded(&path, max_bytes)?;
    Ok(Some(PickedTextFile {
        name: file_display_name(&path),
        text,
    }))
}

#[tauri::command(async)]
pub(crate) async fn dialog_pick_binary_file(
    app: AppHandle,
    filter_name: String,
    extensions: Vec<String>,
    max_bytes: Option<u64>,
) -> Result<Option<PickedBinaryFile>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file();
    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(&filter_name, &ext_refs);
    }
    builder.pick_file(move |picked| {
        let _ = tx.send(picked);
    });
    let Some(file_path) = rx
        .await
        .map_err(|_| "file open dialog was interrupted".to_string())?
    else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("selected file path is unavailable: {e}"))?;
    let data = read_bytes_bounded(&path, max_bytes)?;
    Ok(Some(PickedBinaryFile {
        name: file_display_name(&path),
        data,
    }))
}

// ---------------- Path-addressed commands (desktop-tests ONLY, scoped to test root) ----------------

#[cfg(feature = "desktop-tests")]
#[tauri::command(async)]
pub(crate) fn write_text_file(app: AppHandle, path: String, content: String) -> Result<(), String> {
    let root = crate::desktop_tests::app_dir(&app)?;
    let scoped = ensure_within_root(&root, Path::new(&path))?;
    atomic_replace(&scoped, content.as_bytes())
}

#[cfg(feature = "desktop-tests")]
#[tauri::command(async)]
pub(crate) fn read_text_file(
    app: AppHandle,
    path: String,
    max_bytes: Option<u64>,
) -> Result<String, String> {
    let root = crate::desktop_tests::app_dir(&app)?;
    let scoped = ensure_within_root(&root, Path::new(&path))?;
    read_text_bounded(&scoped, max_bytes)
}

#[cfg(feature = "desktop-tests")]
#[tauri::command(async)]
pub(crate) fn write_binary_file(app: AppHandle, path: String, data: Vec<u8>) -> Result<(), String> {
    let root = crate::desktop_tests::app_dir(&app)?;
    let scoped = ensure_within_root(&root, Path::new(&path))?;
    atomic_replace(&scoped, &data)
}

#[cfg(feature = "desktop-tests")]
#[tauri::command(async)]
pub(crate) fn read_binary_file(
    app: AppHandle,
    path: String,
    max_bytes: Option<u64>,
) -> Result<Vec<u8>, String> {
    let root = crate::desktop_tests::app_dir(&app)?;
    let scoped = ensure_within_root(&root, Path::new(&path))?;
    read_bytes_bounded(&scoped, max_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn atomic_replace_creates_parents_and_persists_bytes() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("nested/deep/file.bin");
        atomic_replace(&path, b"payload").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"payload");
    }

    #[test]
    fn text_file_read_enforces_byte_limit_and_utf8() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("receipt.json");
        std::fs::write(&path, "éé").unwrap();
        assert_eq!(read_text_bounded(&path, Some(4)).unwrap(), "éé");
        assert!(read_text_bounded(&path, Some(3))
            .unwrap_err()
            .contains("exceeds"));
        std::fs::write(&path, [0xff]).unwrap();
        assert!(read_text_bounded(&path, Some(4))
            .unwrap_err()
            .contains("UTF-8"));
    }

    #[test]
    fn binary_file_read_and_write_round_trip_and_enforce_limit() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("register.xlsx");
        let data: Vec<u8> = vec![0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80, 0x7f, 0x00];
        atomic_replace(&path, &data).unwrap();
        assert_eq!(read_bytes_bounded(&path, None).unwrap(), data);
        assert_eq!(read_bytes_bounded(&path, Some(10)).unwrap(), data);
        assert!(read_bytes_bounded(&path, Some(9))
            .unwrap_err()
            .contains("exceeds"));
    }

    #[test]
    fn ensure_within_root_accepts_descendants_and_rejects_escapes() {
        let root = tempdir().unwrap();
        let sibling = tempdir().unwrap();

        let nested = root.path().join("exports/report.docx");
        assert!(ensure_within_root(root.path(), &nested).is_ok());

        assert!(ensure_within_root(root.path(), Path::new("relative/file.json")).is_err());
        let traversal = root.path().join("exports/../../etc/passwd");
        assert!(ensure_within_root(root.path(), &traversal).is_err());
        let outside = sibling.path().join("escape.json");
        assert!(ensure_within_root(root.path(), &outside).is_err());
    }
}
