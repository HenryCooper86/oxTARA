use crate::files::atomic_replace;
use crate::secrets::{
    commit_secret_deletions, contains_plaintext_secret, prepare_settings_for_storage, OsSecretStore,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::AppHandle;
#[cfg(not(feature = "desktop-tests"))]
use tauri::Manager;

pub(crate) const STORAGE_SCHEMA_VERSION: u64 = 1;
static STORAGE_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoredLoadResult {
    pub data: serde_json::Value,
    pub recovered: bool,
    pub warning: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoredProjectList {
    pub projects: Vec<serde_json::Value>,
    pub warnings: Vec<String>,
}

// ---------------- helpers ----------------

#[cfg(feature = "desktop-tests")]
pub(crate) fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    crate::desktop_tests::app_dir(app)
}

#[cfg(not(feature = "desktop-tests"))]
pub(crate) fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("cannot resolve app data dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create app data dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_dir(app)?.join("projects");
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create projects dir: {e}"))?;
    Ok(dir)
}

pub(crate) fn project_file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    validate_project_id(id)?;
    let mut name = id.to_string();
    if !name.ends_with(".tara.json") {
        name.push_str(".tara.json");
    }
    Ok(projects_dir(app)?.join(name))
}

pub(crate) fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_dir(app)?.join("settings.json"))
}

pub(crate) fn validate_project_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 128 {
        return Err("project id must contain between 1 and 128 characters".into());
    }
    if !id
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err("project id contains unsupported characters".into());
    }
    Ok(())
}

pub(crate) fn backup_file(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".bak");
    PathBuf::from(name)
}

pub(crate) fn storage_write_guard() -> MutexGuard<'static, ()> {
    // The guarded state is `()` — there is no invariant a panic could leave
    // violated, so a poisoned lock is safe to recover. Mapping poisoning to an
    // error instead would permanently disable every project/settings save and
    // recovery read until the app is restarted.
    STORAGE_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) fn validate_schema_version(document: &serde_json::Value) -> Result<(), String> {
    let Some(version) = document.get("schemaVersion") else {
        return Ok(()); // legacy documents predate explicit schema versions
    };
    let version = version
        .as_u64()
        .ok_or_else(|| "schemaVersion must be a positive integer".to_string())?;
    if version != STORAGE_SCHEMA_VERSION {
        return Err(format!(
            "unsupported storage schema version {version}; this build supports version {STORAGE_SCHEMA_VERSION}"
        ));
    }
    Ok(())
}

pub(crate) fn validate_project_data(
    data: &serde_json::Value,
    expected_id: Option<&str>,
) -> Result<(), String> {
    let object = data
        .as_object()
        .ok_or_else(|| "project data must be a JSON object".to_string())?;
    let id = object
        .get("id")
        .and_then(serde_json::Value::as_str)
        .filter(|id| !id.is_empty())
        .ok_or_else(|| "project data is missing a valid id".to_string())?;
    validate_project_id(id)?;
    if let Some(expected) = expected_id {
        if id != expected {
            return Err(format!(
                "project id {id:?} does not match storage filename id {expected:?}"
            ));
        }
    }
    if object
        .get("name")
        .and_then(serde_json::Value::as_str)
        .is_none()
    {
        return Err("project data is missing a string name".into());
    }
    if object
        .get("items")
        .and_then(serde_json::Value::as_array)
        .is_none()
    {
        return Err("project data is missing an items array".into());
    }
    Ok(())
}

pub(crate) fn project_data_from_document(
    document: &serde_json::Value,
    expected_id: Option<&str>,
) -> Result<serde_json::Value, String> {
    validate_schema_version(document)?;
    let data = document.get("data").unwrap_or(document);
    validate_project_data(data, expected_id)?;
    Ok(data.clone())
}

pub(crate) fn settings_data_from_document(
    document: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    validate_schema_version(document)?;
    let data = if document.get("schemaVersion").is_some() {
        document
            .get("data")
            .ok_or_else(|| "versioned settings are missing their data field".to_string())?
    } else {
        document
    };
    if !data.is_object() {
        return Err("settings data must be a JSON object".into());
    }
    Ok(data.clone())
}

pub(crate) fn read_validated<F>(path: &Path, validate: &F) -> Result<serde_json::Value, String>
where
    F: Fn(&serde_json::Value) -> Result<serde_json::Value, String>,
{
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    let document: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("cannot parse {}: {e}", path.display()))?;
    validate(&document).map_err(|e| format!("{} is invalid: {e}", path.display()))
}

// A newer envelope can contain evidence this build cannot interpret. Inspect
// just its version before replacing or removing a copy, including by recovery.
pub(crate) fn compatible_copy_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
    #[derive(Deserialize)]
    struct EnvelopeVersion {
        #[serde(rename = "schemaVersion")]
        version: Option<u64>,
    }
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound || path.is_dir() => {
            return Ok(None)
        }
        Err(error) => return Err(format!("Cannot inspect {}: {error}", path.display())),
    };
    if let Ok(EnvelopeVersion {
        version: Some(version),
    }) = serde_json::from_slice(&bytes)
    {
        if version > STORAGE_SCHEMA_VERSION {
            return Err(format!(
                "Open this file with a newer version of oxTARA. {} uses storage version {version}.",
                path.display()
            ));
        }
    }
    Ok(Some(bytes))
}

pub(crate) fn check_storage_copies(path: &Path) -> Result<(), String> {
    compatible_copy_bytes(path)?;
    compatible_copy_bytes(&backup_file(path))?;
    Ok(())
}

pub(crate) fn read_with_recovery<F>(path: &Path, validate: &F) -> Result<StoredLoadResult, String>
where
    F: Fn(&serde_json::Value) -> Result<serde_json::Value, String>,
{
    match read_validated(path, validate) {
        Ok(data) => Ok(StoredLoadResult {
            data,
            recovered: false,
            warning: None,
        }),
        Err(_) => {
            let _write_guard = storage_write_guard();
            let primary_error = match read_validated(path, validate) {
                Ok(data) => {
                    return Ok(StoredLoadResult {
                        data,
                        recovered: false,
                        warning: None,
                    })
                }
                Err(error) => error,
            };
            let backup = backup_file(path);
            check_storage_copies(path)?;
            match read_validated(&backup, validate) {
                Ok(data) => {
                    let backup_bytes = std::fs::read(&backup)
                        .map_err(|e| format!("cannot read recovery backup: {e}"))?;
                    atomic_replace(path, &backup_bytes)?;
                    let filename = path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or("stored data");
                    let subject = if filename.ends_with(".tara.json") {
                        data.get("name")
                            .and_then(|name| name.as_str())
                            .map(|name| format!("{name} ({filename})"))
                            .unwrap_or_else(|| filename.to_owned())
                    } else {
                        filename.to_owned()
                    };
                    Ok(StoredLoadResult {
                        data,
                        recovered: true,
                        warning: Some(format!(
                            "Recovered {subject} from its last valid backup. The primary copy failed validation: {primary_error}"
                        )),
                    })
                }
                Err(backup_error) => Err(format!(
                    "stored data is unavailable. Primary error: {primary_error}. Backup error: {backup_error}"
                )),
            }
        }
    }
}

pub(crate) fn write_json_with_backup<F>(
    path: &Path,
    document: &serde_json::Value,
    validate: &F,
) -> Result<(), String>
where
    F: Fn(&serde_json::Value) -> Result<serde_json::Value, String>,
{
    let next_data = validate(document)?;
    let bytes = serde_json::to_vec_pretty(document)
        .map_err(|e| format!("cannot serialize stored data: {e}"))?;
    let _write_guard = storage_write_guard();

    let backup = backup_file(path);
    let backup_bytes = compatible_copy_bytes(&backup)?;
    let validated_data = |bytes: &[u8]| {
        serde_json::from_slice::<serde_json::Value>(bytes)
            .ok()
            .and_then(|value| validate(&value).ok())
    };
    if let Some(current_bytes) = compatible_copy_bytes(path)? {
        if let Some(current_data) = validated_data(&current_bytes) {
            if current_data != next_data
                || backup_bytes.as_deref().and_then(validated_data).is_none()
            {
                atomic_replace(&backup, &current_bytes)?;
            }
            if current_bytes == bytes {
                return Ok(());
            }
        }
    }

    atomic_replace(path, &bytes)
}

fn settings_backup_needs_scrub(path: &Path) -> bool {
    let backup = backup_file(path);
    if !backup.exists() {
        return false;
    }
    read_validated(&backup, &settings_data_from_document)
        .map(|data| contains_plaintext_secret(&data))
        .unwrap_or(true)
}

/// Settings have a stricter write boundary than projects: a legacy primary or
/// backup may contain provider keys. Never rotate such a copy into the backup,
/// and never leave an unreadable backup in place when it could still contain
/// recoverable plaintext credential bytes.
fn write_settings_with_backup(path: &Path, document: &serde_json::Value) -> Result<(), String> {
    settings_data_from_document(document)?;
    let bytes = serde_json::to_vec_pretty(document)
        .map_err(|e| format!("cannot serialize stored settings: {e}"))?;
    let _write_guard = storage_write_guard();

    compatible_copy_bytes(&backup_file(path))?;
    if let Some(current_bytes) = compatible_copy_bytes(path)? {
        let current_is_sanitized = serde_json::from_slice::<serde_json::Value>(&current_bytes)
            .ok()
            .and_then(|value| settings_data_from_document(&value).ok())
            .is_some_and(|data| !contains_plaintext_secret(&data));
        if current_is_sanitized {
            atomic_replace(&backup_file(path), &current_bytes)?;
        }
    }

    atomic_replace(path, &bytes)?;

    let backup = backup_file(path);
    if backup.exists() {
        let backup_is_sanitized = read_validated(&backup, &settings_data_from_document)
            .map(|data| !contains_plaintext_secret(&data))
            .unwrap_or(false);
        if !backup_is_sanitized {
            atomic_replace(&backup, &bytes)?;
        }
    }
    Ok(())
}

fn stored_project_paths(dir: &Path) -> Result<BTreeSet<PathBuf>, String> {
    let mut paths = BTreeSet::new();
    let entries =
        std::fs::read_dir(dir).map_err(|e| format!("cannot read projects directory: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("cannot inspect projects directory: {e}"))?;
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if name.ends_with(".tara.json") {
            paths.insert(path);
        } else if let Some(primary_name) = name.strip_suffix(".tara.json.bak") {
            paths.insert(dir.join(format!("{primary_name}.tara.json")));
        }
    }
    Ok(paths)
}

// ---------------- Commands: settings ----------------

fn default_settings_value() -> serde_json::Value {
    serde_json::json!({
        "activeProviderId": "tara-offline",
        "routingMode": "manual",
        "providers": [{
            "id": "tara-offline",
            "name": "Tara built-in intelligence",
            "protocol": "offline",
            "baseUrl": "",
            "apiKey": "",
            "credentialStored": false,
            "model": "Automotive threat knowledge base",
            "enabled": true,
            "priority": 999,
            "tags": ["offline", "private", "automotive"]
        }],
        "temperature": 0.4,
        "systemPrompt": ""
    })
}

#[tauri::command(async)]
pub(crate) fn load_settings(app: AppHandle) -> Result<StoredLoadResult, String> {
    let path = settings_file(&app)?;
    if !path.exists() && !backup_file(&path).exists() {
        return Ok(StoredLoadResult {
            data: default_settings_value(),
            recovered: false,
            warning: None,
        });
    }
    let mut stored = read_with_recovery(&path, &settings_data_from_document)?;
    check_storage_copies(&path)?;
    let prepared = prepare_settings_for_storage(&stored.data, None, &OsSecretStore)?;
    let migrated = prepared.data != stored.data || settings_backup_needs_scrub(&path);
    if migrated {
        let document = serde_json::json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": prepared.data,
        });
        write_settings_with_backup(&path, &document)?;
        stored.data = document["data"].clone();
        if let Some(warning) = stored.warning.take() {
            stored.warning = Some(format!(
                "{warning} Provider settings were also secured with OS credential storage."
            ));
        }
    }
    Ok(stored)
}

#[tauri::command(async)]
pub(crate) fn save_settings(
    app: AppHandle,
    settings: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let path = settings_file(&app)?;
    if !settings.is_object() {
        return Err("settings data must be a JSON object".into());
    }
    check_storage_copies(&path)?;
    let previous = if path.exists() || backup_file(&path).exists() {
        read_with_recovery(&path, &settings_data_from_document)
            .ok()
            .map(|stored| stored.data)
    } else {
        None
    };
    let prepared = prepare_settings_for_storage(&settings, previous.as_ref(), &OsSecretStore)?;
    let document = serde_json::json!({
        "schemaVersion": STORAGE_SCHEMA_VERSION,
        "data": prepared.data,
    });
    write_settings_with_backup(&path, &document)?;
    commit_secret_deletions(&prepared.delete_after_commit, &OsSecretStore)?;
    Ok(document["data"].clone())
}

// ---------------- Commands: projects ----------------

#[tauri::command(async)]
pub(crate) fn list_project_data(app: AppHandle) -> Result<StoredProjectList, String> {
    let dir = projects_dir(&app)?;
    let mut projects = Vec::new();
    let mut warnings = Vec::new();
    for path in stored_project_paths(&dir)? {
        let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let Some(id) = file_name.strip_suffix(".tara.json") else {
            continue;
        };
        let validate =
            |document: &serde_json::Value| project_data_from_document(document, Some(id));
        match read_with_recovery(&path, &validate) {
            Ok(result) => {
                projects.push(result.data);
                if let Some(warning) = result.warning {
                    warnings.push(warning);
                }
            }
            Err(error) => warnings.push(format!("Could not load {file_name}: {error}")),
        }
    }
    Ok(StoredProjectList { projects, warnings })
}

#[tauri::command(async)]
pub(crate) fn stored_project_exists(app: AppHandle, id: String) -> Result<bool, String> {
    let path = project_file(&app, &id)?;
    for candidate in [&path, &backup_file(&path)] {
        if candidate
            .try_exists()
            .map_err(|error| format!("Cannot check project storage: {error}"))?
        {
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command(async)]
pub(crate) fn load_project(app: AppHandle, id: String) -> Result<StoredLoadResult, String> {
    let path = project_file(&app, &id)?;
    read_with_recovery(&path, &|document| {
        project_data_from_document(document, Some(&id))
    })
}

#[tauri::command(async)]
pub(crate) fn save_project(
    app: AppHandle,
    id: String,
    meta: serde_json::Value,
    data: serde_json::Value,
) -> Result<(), String> {
    let path = project_file(&app, &id)?;
    validate_project_data(&data, Some(&id))?;
    let document = serde_json::json!({
        "schemaVersion": STORAGE_SCHEMA_VERSION,
        "meta": meta,
        "data": data,
    });
    write_json_with_backup(&path, &document, &|document| {
        project_data_from_document(document, Some(&id))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    fn project(id: &str, name: &str) -> serde_json::Value {
        json!({ "id": id, "name": name, "items": [] })
    }

    fn project_document(id: &str, name: &str) -> serde_json::Value {
        json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "meta": { "name": name },
            "data": project(id, name),
        })
    }

    #[test]
    fn project_ids_reject_paths_and_unsupported_characters() {
        for id in ["", "../settings", "project/name", "project.name", "a b"] {
            assert!(
                validate_project_id(id).is_err(),
                "{id:?} should be rejected"
            );
        }
        assert!(validate_project_id("prj_123-alpha").is_ok());
        assert!(validate_project_id(&"a".repeat(128)).is_ok());
        assert!(validate_project_id(&"a".repeat(129)).is_err());
    }

    #[test]
    fn project_documents_support_legacy_data_and_reject_incompatible_versions() {
        let legacy = project("prj_legacy", "Legacy");
        assert_eq!(
            project_data_from_document(&legacy, Some("prj_legacy")).unwrap(),
            legacy
        );

        let previous_envelope = json!({
            "meta": { "name": "Previous" },
            "data": project("prj_previous", "Previous"),
        });
        assert_eq!(
            project_data_from_document(&previous_envelope, Some("prj_previous")).unwrap(),
            project("prj_previous", "Previous")
        );

        let future = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION + 1,
            "data": project("prj_future", "Future"),
        });
        assert!(project_data_from_document(&future, Some("prj_future")).is_err());
        assert!(project_data_from_document(&legacy, Some("another_id")).is_err());
    }

    #[test]
    fn settings_documents_support_legacy_and_versioned_shapes() {
        let legacy = json!({ "temperature": 0.4 });
        assert_eq!(settings_data_from_document(&legacy).unwrap(), legacy);

        let versioned = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": { "temperature": 0.7 },
        });
        assert_eq!(
            settings_data_from_document(&versioned).unwrap(),
            json!({ "temperature": 0.7 })
        );
        assert!(settings_data_from_document(&json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION
        }))
        .is_err());
    }

    #[test]
    fn settings_writes_scrub_plaintext_primary_and_backup_copies() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("settings.json");
        let legacy = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": {
                "providers": [{
                    "id": "cloud-1",
                    "protocol": "openai-compatible",
                    "apiKey": "plaintext-primary"
                }]
            }
        });
        let legacy_backup = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": {
                "providers": [{
                    "id": "cloud-1",
                    "protocol": "openai-compatible",
                    "apiKey": "plaintext-backup"
                }]
            }
        });
        std::fs::write(&path, serde_json::to_vec_pretty(&legacy).unwrap()).unwrap();
        std::fs::write(
            backup_file(&path),
            serde_json::to_vec_pretty(&legacy_backup).unwrap(),
        )
        .unwrap();

        let sanitized = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": {
                "providers": [{
                    "id": "cloud-1",
                    "protocol": "openai-compatible",
                    "apiKey": "",
                    "credentialStored": true
                }]
            }
        });
        write_settings_with_backup(&path, &sanitized).unwrap();

        for stored_path in [&path, &backup_file(&path)] {
            let bytes = std::fs::read_to_string(stored_path).unwrap();
            assert!(!bytes.contains("plaintext-primary"));
            assert!(!bytes.contains("plaintext-backup"));
            let document: serde_json::Value = serde_json::from_str(&bytes).unwrap();
            let data = settings_data_from_document(&document).unwrap();
            assert!(!contains_plaintext_secret(&data));
        }
    }

    #[test]
    fn production_csp_is_enabled_and_keeps_remote_networking_out_of_the_webview() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = &config["app"]["security"]["csp"];
        assert!(csp.is_object(), "production CSP must not be null or absent");
        assert_eq!(csp["connect-src"], "ipc: http://ipc.localhost");
        assert_eq!(csp["object-src"], "'none'");
        assert_eq!(csp["frame-ancestors"], "'none'");
        assert!(!csp["script-src"].as_str().unwrap().contains("unsafe-eval"));
    }

    #[test]
    fn writes_rotate_only_valid_primary_data_into_the_backup() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("prj_test.tara.json");
        let validate =
            |document: &serde_json::Value| project_data_from_document(document, Some("prj_test"));
        let first = project_document("prj_test", "First");
        let second = project_document("prj_test", "Second");

        write_json_with_backup(&path, &first, &validate).unwrap();
        assert!(!backup_file(&path).exists());
        write_json_with_backup(&path, &second, &validate).unwrap();

        assert_eq!(read_validated(&path, &validate).unwrap()["name"], "Second");
        assert_eq!(
            read_validated(&backup_file(&path), &validate).unwrap()["name"],
            "First"
        );

        std::fs::write(&path, b"{ damaged primary").unwrap();
        let third = project_document("prj_test", "Third");
        write_json_with_backup(&path, &third, &validate).unwrap();
        assert_eq!(read_validated(&path, &validate).unwrap()["name"], "Third");
        assert_eq!(
            read_validated(&backup_file(&path), &validate).unwrap()["name"],
            "First",
            "a corrupt primary must never replace the last-known-good backup"
        );
    }

    #[test]
    fn repeat_project_saves_keep_the_previous_revision_and_repair_missing_backups() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("prj_test.tara.json");
        let backup = backup_file(&path);
        let validate =
            |document: &serde_json::Value| project_data_from_document(document, Some("prj_test"));
        let save = |document| write_json_with_backup(&path, document, &validate).unwrap();
        let first = project_document("prj_test", "Original scope");
        let changed = project_document("prj_test", "Reviewed scope");
        save(&first);
        save(&changed);
        let previous = std::fs::read(&backup).unwrap();
        save(&changed);
        assert_eq!(std::fs::read(&backup).unwrap(), previous);

        let mut refreshed = changed.clone();
        refreshed["meta"] = json!({"itemCount": 0});
        save(&refreshed);
        assert_eq!(std::fs::read(&backup).unwrap(), previous);
        let saved: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(saved, refreshed);

        std::fs::write(&path, b"{ damaged primary").unwrap();
        let recovered = read_with_recovery(&path, &validate).unwrap();
        assert!(recovered.recovered);
        assert_eq!(recovered.data["name"], "Original scope");
        save(&refreshed);
        std::fs::remove_file(&backup).unwrap();
        save(&refreshed);
        assert_eq!(
            read_validated(&backup, &validate).unwrap()["name"],
            "Reviewed scope"
        );
        std::fs::write(&backup, b"{ damaged backup").unwrap();
        save(&refreshed);
        assert_eq!(
            read_validated(&backup, &validate).unwrap()["name"],
            "Reviewed scope"
        );
    }

    #[test]
    fn corrupt_primary_is_repaired_from_the_last_valid_backup() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("prj_test.tara.json");
        let validate =
            |document: &serde_json::Value| project_data_from_document(document, Some("prj_test"));

        write_json_with_backup(&path, &project_document("prj_test", "First"), &validate).unwrap();
        write_json_with_backup(&path, &project_document("prj_test", "Second"), &validate).unwrap();
        std::fs::write(&path, b"not json").unwrap();

        let recovered = read_with_recovery(&path, &validate).unwrap();
        assert!(recovered.recovered);
        assert!(recovered
            .warning
            .unwrap()
            .contains("Recovered First (prj_test.tara.json)"));
        assert_eq!(recovered.data["name"], "First");
        assert_eq!(
            read_validated(&path, &validate).unwrap()["name"],
            "First",
            "recovery should repair the primary copy"
        );
    }

    #[test]
    fn newer_storage_copy_survives_recovery_and_save() {
        for settings in [false, true] {
            for newer_primary in [false, true] {
                let temp = tempdir().unwrap();
                let path = temp.path().join(if settings {
                    "settings.json"
                } else {
                    "prj_test.tara.json"
                });
                let backup = backup_file(&path);
                let current = if settings {
                    json!({"schemaVersion": 1, "data": {"temperature": 0.4}})
                } else {
                    project_document("prj_test", "Previous revision")
                };
                let mut newer = current.clone();
                newer["schemaVersion"] = json!(STORAGE_SCHEMA_VERSION + 1);
                newer["data"]["newEvidence"] = json!("latest revision");
                let newer = serde_json::to_vec(&newer).unwrap();
                let previous = serde_json::to_vec(&current).unwrap();
                let (primary_bytes, backup_bytes) = if newer_primary {
                    (&newer, &previous)
                } else {
                    (&previous, &newer)
                };
                std::fs::write(&path, primary_bytes).unwrap();
                std::fs::write(&backup, backup_bytes).unwrap();
                let validate = |document: &serde_json::Value| {
                    if settings {
                        settings_data_from_document(document)
                    } else {
                        project_data_from_document(document, Some("prj_test"))
                    }
                };
                if newer_primary {
                    let error = read_with_recovery(&path, &validate)
                        .err()
                        .expect("newer primary must survive recovery");
                    assert!(error.contains("newer version of oxTARA"), "{error}");
                }
                let save = if settings {
                    write_settings_with_backup(&path, &current)
                } else {
                    write_json_with_backup(&path, &current, &validate)
                };
                assert!(save.unwrap_err().contains("newer version of oxTARA"));
                assert_eq!(std::fs::read(&path).unwrap(), *primary_bytes);
                assert_eq!(std::fs::read(&backup).unwrap(), *backup_bytes);
            }
        }
    }

    #[test]
    fn project_discovery_includes_backup_only_documents() {
        let temp = tempdir().unwrap();
        let primary = temp.path().join("prj_backup.tara.json");
        std::fs::write(
            backup_file(&primary),
            serde_json::to_vec(&project_document("prj_backup", "Backup")).unwrap(),
        )
        .unwrap();
        std::fs::write(temp.path().join("ignore.txt"), b"ignore").unwrap();

        let paths = stored_project_paths(temp.path()).unwrap();
        assert_eq!(paths.into_iter().collect::<Vec<_>>(), vec![primary]);
    }

    #[test]
    fn schema_version_accepts_legacy_and_rejects_unknown_or_mistyped() {
        assert!(validate_schema_version(&json!({"data": {}})).is_ok());
        assert!(validate_schema_version(&json!({"schemaVersion": STORAGE_SCHEMA_VERSION})).is_ok());

        let future = validate_schema_version(&json!({"schemaVersion": STORAGE_SCHEMA_VERSION + 1}))
            .unwrap_err();
        assert!(
            future.contains(&STORAGE_SCHEMA_VERSION.to_string()),
            "{future}"
        );
        assert!(validate_schema_version(&json!({"schemaVersion": "1"})).is_err());
    }

    #[test]
    fn project_data_rejects_malformed_shapes_and_id_mismatches() {
        let valid = json!({"id": "prj_ok", "name": "Ok", "items": []});
        assert!(validate_project_data(&valid, None).is_ok());
        assert!(validate_project_data(&valid, Some("prj_ok")).is_ok());

        assert!(validate_project_data(&json!("not an object"), None).is_err());
        assert!(validate_project_data(&json!({"name": "x", "items": []}), None).is_err());
        assert!(validate_project_data(&json!({"id": "", "name": "x", "items": []}), None).is_err());
        assert!(
            validate_project_data(&json!({"id": "prj/../x", "name": "x", "items": []}), None)
                .is_err()
        );
        assert!(validate_project_data(&valid, Some("another_id")).is_err());
        assert!(validate_project_data(&json!({"id": "prj_ok", "items": []}), None).is_err());
        assert!(validate_project_data(&json!({"id": "prj_ok", "name": "Ok"}), None).is_err());
    }

    #[test]
    fn default_settings_provide_an_offline_provider_and_expected_shape() {
        let defaults = default_settings_value();
        assert_eq!(defaults["activeProviderId"], "tara-offline");
        assert_eq!(defaults["routingMode"], "manual");
        let providers = defaults["providers"].as_array().unwrap();
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0]["id"], "tara-offline");
        assert_eq!(providers[0]["protocol"], "offline");
        assert_eq!(providers[0]["enabled"], true);
        assert!(defaults["temperature"].as_f64().is_some());
        assert!(defaults.get("systemPrompt").is_some());
    }

    #[test]
    fn backup_file_appends_the_backup_suffix() {
        assert_eq!(
            backup_file(Path::new("settings.json")),
            PathBuf::from("settings.json.bak")
        );
        assert_eq!(
            backup_file(Path::new("/a/b/prj.tara.json")),
            PathBuf::from("/a/b/prj.tara.json.bak")
        );
    }

    #[test]
    fn read_validated_reports_parse_and_validation_failures() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("doc.json");
        let validate = |document: &serde_json::Value| {
            if document.get("ok").and_then(serde_json::Value::as_bool) == Some(true) {
                Ok(document.clone())
            } else {
                Err("not ok".into())
            }
        };

        std::fs::write(&path, serde_json::to_vec(&json!({"ok": true})).unwrap()).unwrap();
        assert_eq!(
            read_validated(&path, &validate).unwrap(),
            json!({"ok": true})
        );

        std::fs::write(&path, b"{ not json").unwrap();
        assert!(read_validated(&path, &validate)
            .unwrap_err()
            .contains("cannot parse"));

        std::fs::write(&path, serde_json::to_vec(&json!({"ok": false})).unwrap()).unwrap();
        let error = read_validated(&path, &validate).unwrap_err();
        assert!(error.contains("is invalid"), "{error}");
        assert!(error.contains("not ok"), "{error}");
    }

    #[test]
    fn settings_backup_needs_scrub_detects_plaintext_and_sanitized_backups() {
        let temp = tempdir().unwrap();
        let path = temp.path().join("settings.json");
        assert!(!settings_backup_needs_scrub(&path));

        let plaintext = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": { "providers": [{ "id": "c1", "protocol": "openai-compatible", "apiKey": "secret" }] }
        });
        std::fs::write(backup_file(&path), serde_json::to_vec(&plaintext).unwrap()).unwrap();
        assert!(settings_backup_needs_scrub(&path));

        let sanitized = json!({
            "schemaVersion": STORAGE_SCHEMA_VERSION,
            "data": { "providers": [{ "id": "c1", "protocol": "openai-compatible", "apiKey": "", "credentialStored": true }] }
        });
        std::fs::write(backup_file(&path), serde_json::to_vec(&sanitized).unwrap()).unwrap();
        assert!(!settings_backup_needs_scrub(&path));
    }
}
