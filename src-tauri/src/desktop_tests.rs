//! Native test instrumentation. This entire module is absent from normal builds.
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const IDENTIFIER: &str = "com.oxtara.taraagent.desktop-tests";
const MARKER: &str = ".oxtara-test-root";
const MARKER_CONTENT: &str = "oxTARA isolated desktop tests\n";

fn verify_root(identifier: &str, root: Option<&Path>) -> Result<PathBuf, String> {
    if identifier != IDENTIFIER {
        return Err(format!("desktop tests require identifier {IDENTIFIER}"));
    }
    let root = root.ok_or("desktop tests require OXTARA_TEST_DATA_DIR")?;
    if !root.is_absolute() {
        return Err("OXTARA_TEST_DATA_DIR must be absolute".into());
    }
    // Strip trailing separators and `.` before lstat: on Unix, lstat("link/")
    // follows the link even though lstat("link") correctly reports a symlink.
    let root: PathBuf = root.components().collect();
    let metadata = std::fs::symlink_metadata(&root)
        .map_err(|e| format!("cannot inspect desktop test root: {e}"))?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err("desktop test root must be a directory, not a symlink".into());
    }
    let canonical = root
        .canonicalize()
        .map_err(|e| format!("cannot canonicalize desktop test root: {e}"))?;
    if !canonical
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with("oxtara-desktop-tests-"))
    {
        return Err("desktop test root name must start with oxtara-desktop-tests-".into());
    }
    let marker = canonical.join(MARKER);
    let metadata = std::fs::symlink_metadata(&marker)
        .map_err(|e| format!("cannot inspect desktop test root marker: {e}"))?;
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err("desktop test root marker must be a regular file, not a symlink".into());
    }
    if std::fs::read(&marker).map_err(|e| format!("cannot read desktop test root marker: {e}"))?
        != MARKER_CONTENT.as_bytes()
    {
        return Err("desktop test root marker has invalid content".into());
    }
    Ok(canonical)
}

/// Constructed before Tauri starts any WebView or embedded driver server.
pub(crate) struct IsolatedRoot(PathBuf);

impl IsolatedRoot {
    pub(crate) fn from_environment(identifier: &str) -> Result<Self, String> {
        let root = std::env::var_os("OXTARA_TEST_DATA_DIR").map(PathBuf::from);
        verify_root(identifier, root.as_deref()).map(Self)
    }

    fn checked_path(&self, identifier: &str) -> Result<PathBuf, String> {
        let verified = verify_root(identifier, Some(&self.0))?;
        if verified != self.0 {
            return Err("desktop test root changed after startup".into());
        }
        Ok(verified)
    }
}

pub(crate) fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.state::<IsolatedRoot>()
        .checked_path(&app.config().identifier)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopTestInfo {
    data_dir: String,
    identifier: String,
    backend: &'static str,
}

#[tauri::command]
pub(crate) fn desktop_test_info(app: AppHandle) -> Result<DesktopTestInfo, String> {
    let root = app_dir(&app)?;
    Ok(DesktopTestInfo {
        data_dir: root
            .to_str()
            .ok_or("desktop test root must be valid Unicode")?
            .to_owned(),
        identifier: app.config().identifier.clone(),
        backend: "native",
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> tempfile::TempDir {
        let root = tempfile::Builder::new()
            .prefix("oxtara-desktop-tests-")
            .tempdir()
            .unwrap();
        std::fs::write(root.path().join(MARKER), MARKER_CONTENT).unwrap();
        root
    }

    #[test]
    fn accepts_only_verified_isolated_root_and_returns_canonical_path() {
        let root = root();
        assert_eq!(
            verify_root(IDENTIFIER, Some(root.path())).unwrap(),
            root.path().canonicalize().unwrap()
        );
    }

    #[test]
    fn refuses_production_identifier_even_with_valid_root() {
        let root = root();
        assert!(verify_root("com.oxtara.taraagent", Some(root.path())).is_err());
    }

    #[test]
    fn refuses_missing_relative_nonexistent_and_wrongly_named_roots() {
        assert!(verify_root(IDENTIFIER, None).is_err());
        assert!(verify_root(IDENTIFIER, Some(Path::new("oxtara-desktop-tests-relative"))).is_err());
        let parent = tempfile::tempdir().unwrap();
        assert!(verify_root(
            IDENTIFIER,
            Some(&parent.path().join("oxtara-desktop-tests-missing"))
        )
        .is_err());
        std::fs::write(parent.path().join(MARKER), MARKER_CONTENT).unwrap();
        assert!(verify_root(IDENTIFIER, Some(parent.path())).is_err());
    }

    #[test]
    fn refuses_missing_invalid_and_non_file_markers() {
        let root = root();
        let marker = root.path().join(MARKER);
        std::fs::remove_file(&marker).unwrap();
        assert!(verify_root(IDENTIFIER, Some(root.path())).is_err());
        std::fs::write(&marker, "oxTARA isolated desktop tests").unwrap();
        assert!(verify_root(IDENTIFIER, Some(root.path())).is_err());
        std::fs::remove_file(&marker).unwrap();
        std::fs::create_dir(&marker).unwrap();
        assert!(verify_root(IDENTIFIER, Some(root.path())).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_roots_and_markers() {
        use std::os::unix::fs::symlink;
        let root = root();
        let parent = tempfile::tempdir().unwrap();
        let alias = parent.path().join("oxtara-desktop-tests-symlink");
        symlink(root.path(), &alias).unwrap();
        assert!(verify_root(IDENTIFIER, Some(&alias)).is_err());
        let trailing_alias = PathBuf::from(format!("{}/", alias.display()));
        assert!(verify_root(IDENTIFIER, Some(&trailing_alias)).is_err());
        let marker = root.path().join(MARKER);
        std::fs::remove_file(&marker).unwrap();
        let marker_target = parent.path().join("marker");
        std::fs::write(&marker_target, MARKER_CONTENT).unwrap();
        symlink(marker_target, marker).unwrap();
        assert!(verify_root(IDENTIFIER, Some(root.path())).is_err());
    }

    #[test]
    fn rechecks_marker_before_storage_access() {
        let root = root();
        let isolated = IsolatedRoot(verify_root(IDENTIFIER, Some(root.path())).unwrap());
        std::fs::remove_file(root.path().join(MARKER)).unwrap();
        assert!(isolated.checked_path(IDENTIFIER).is_err());
    }
}
