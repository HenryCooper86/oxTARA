// oxTARA — Rust backend
// ISO/SAE 21434 threat analysis & risk assessment desktop app.
// Responsibilities: project persistence (JSON in app data dir), AI provider
// streaming (OpenAI-compatible, Anthropic, Gemini, and Ollama), settings, file export.
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::future::Future;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager};
use tempfile::NamedTempFile;

#[cfg(feature = "desktop-tests")]
mod desktop_tests;
mod project_trash;
mod secrets;
use secrets::{
    commit_secret_deletions, contains_plaintext_secret, prepare_settings_for_storage,
    resolve_provider_api_key, OsSecretStore,
};

const DEFAULT_SYSTEM_PROMPT: &str = "You are oxTARA, an expert automotive cybersecurity analyst specialising in ISO/SAE 21434 Threat Analysis and Risk Assessment. Answer precisely, using automotive domain terminology (ECU, CAN, Ethernet, OTA, HSM, secure boot, etc.). When asked for structured data, reply with valid JSON only.";
const STORAGE_SCHEMA_VERSION: u64 = 1;
static STORAGE_WRITE_LOCK: Mutex<()> = Mutex::new(());

// ---------------- Settings ----------------

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub base_url: String,
    pub api_key: String,
    #[serde(default)]
    pub credential_stored: bool,
    pub model: String,
    pub enabled: bool,
    pub priority: u32,
    pub tags: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMsg {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequest {
    pub signal_id: String,
    pub provider: AiProviderConfig,
    pub temperature: f64,
    pub system_prompt: String,
    pub messages: Vec<ChatMsg>,
    pub max_tokens: Option<u32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenEvent {
    signal_id: String,
    delta: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusEvent {
    signal_id: String,
    status: String, // connecting | streaming | done | error
    message: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredLoadResult {
    data: serde_json::Value,
    recovered: bool,
    warning: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredProjectList {
    projects: Vec<serde_json::Value>,
    warnings: Vec<String>,
}

// ---------------- helpers ----------------

#[cfg(feature = "desktop-tests")]
fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    desktop_tests::app_dir(app)
}

#[cfg(not(feature = "desktop-tests"))]
fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("cannot resolve app data dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create app data dir: {e}"))?;
    Ok(dir)
}

fn projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_dir(app)?.join("projects");
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create projects dir: {e}"))?;
    Ok(dir)
}

fn project_file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    validate_project_id(id)?;
    let mut name = id.to_string();
    if !name.ends_with(".tara.json") {
        name.push_str(".tara.json");
    }
    Ok(projects_dir(app)?.join(name))
}

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_dir(app)?.join("settings.json"))
}

fn validate_project_id(id: &str) -> Result<(), String> {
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

fn backup_file(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".bak");
    PathBuf::from(name)
}

fn storage_write_guard() -> MutexGuard<'static, ()> {
    // The guarded state is `()` — there is no invariant a panic could leave
    // violated, so a poisoned lock is safe to recover. Mapping poisoning to an
    // error instead would permanently disable every project/settings save and
    // recovery read until the app is restarted.
    STORAGE_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(unix)]
fn sync_parent(parent: &Path) -> Result<(), String> {
    std::fs::File::open(parent)
        .and_then(|dir| dir.sync_all())
        .map_err(|e| format!("cannot sync storage directory: {e}"))
}

#[cfg(not(unix))]
fn sync_parent(_parent: &Path) -> Result<(), String> {
    Ok(())
}

/// Replace a file from a fully-written temporary file in the same directory.
/// Keeping the temporary file beside the destination is what makes the final
/// persist an atomic rename on supported filesystems; syncing both the file and
/// its parent makes the rename durable across a sudden process or power loss.
fn atomic_replace(path: &Path, bytes: &[u8]) -> Result<(), String> {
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

fn validate_schema_version(document: &serde_json::Value) -> Result<(), String> {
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

fn validate_project_data(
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

fn project_data_from_document(
    document: &serde_json::Value,
    expected_id: Option<&str>,
) -> Result<serde_json::Value, String> {
    validate_schema_version(document)?;
    let data = document.get("data").unwrap_or(document);
    validate_project_data(data, expected_id)?;
    Ok(data.clone())
}

fn settings_data_from_document(document: &serde_json::Value) -> Result<serde_json::Value, String> {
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

fn read_validated<F>(path: &Path, validate: &F) -> Result<serde_json::Value, String>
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
fn compatible_copy_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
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

fn check_storage_copies(path: &Path) -> Result<(), String> {
    compatible_copy_bytes(path)?;
    compatible_copy_bytes(&backup_file(path))?;
    Ok(())
}

fn read_with_recovery<F>(path: &Path, validate: &F) -> Result<StoredLoadResult, String>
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
            // A save may have completed between the first read and this lock.
            // Re-read while holding the mutation lock before deciding recovery
            // is still necessary, then keep the repair atomic with respect to
            // saves and deletes.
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
                    let filename = path.file_name().and_then(|name| name.to_str()).unwrap_or("stored data");
                    let subject = if filename.ends_with(".tara.json") {
                        data.get("name").and_then(|name| name.as_str())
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

fn write_json_with_backup<F>(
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

    // Only a copy that still parses and validates is allowed to replace the
    // last-known-good backup. If the primary is already damaged, preserve the
    // existing backup and write the new document directly.
    let backup = backup_file(path);
    let backup_bytes = compatible_copy_bytes(&backup)?;
    let validated_data = |bytes: &[u8]| {
        serde_json::from_slice::<serde_json::Value>(bytes)
            .ok()
            .and_then(|value| validate(&value).ok())
    };
    if let Some(current_bytes) = compatible_copy_bytes(path)? {
        if let Some(current_data) = validated_data(&current_bytes) {
            // Save and reopen may repeat a revision or refresh only its summary.
            // Keep the previous revision unless the backup itself needs repair.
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
fn load_settings(app: AppHandle) -> Result<StoredLoadResult, String> {
    let path = settings_file(&app)?;
    if !path.exists() && !backup_file(&path).exists() {
        return Ok(StoredLoadResult {
            data: default_settings_value(),
            recovered: false,
            warning: None,
        });
    }
    let mut stored = read_with_recovery(&path, &settings_data_from_document)?;
    // Credential migration can update the keychain before writing its envelope.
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
fn save_settings(app: AppHandle, settings: serde_json::Value) -> Result<serde_json::Value, String> {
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
fn list_project_data(app: AppHandle) -> Result<StoredProjectList, String> {
    // Returns the stored `data` blob for every project, so the frontend can derive
    // the project metadata itself.
    //
    // This replaced a `list_projects` command that returned the `meta` blob written at
    // save time. Several of that blob's fields -- highRiskCount, criticalRiskCount,
    // openTreatmentCount, readinessScore, nextAction -- are a function of the user's
    // attack-feasibility aggregation method, which they can change at any time. A meta
    // written under one method and read under another is simply wrong, and the dashboard
    // would total a mixture of both across projects.
    //
    // Recomputing here would mean a second implementation of the ISO/SAE 21434 risk
    // math in Rust, which would drift from engine.ts. Handing back the data instead
    // keeps exactly one implementation and makes the desktop path behave the same as
    // the browser fallback, which already recomputes from stored project data.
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
fn stored_project_exists(app: AppHandle, id: String) -> Result<bool, String> {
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
fn load_project(app: AppHandle, id: String) -> Result<StoredLoadResult, String> {
    let path = project_file(&app, &id)?;
    read_with_recovery(&path, &|document| {
        project_data_from_document(document, Some(&id))
    })
}

/// `meta` is stored but never read back. It used to be returned by a `list_projects`
/// command, which was removed: several of its fields (highRiskCount, criticalRiskCount,
/// openTreatmentCount, readinessScore, nextAction) are functions of the user's
/// attack-feasibility aggregation method, so a blob written under one method and read
/// under another is wrong by construction. The frontend now derives all of it from
/// `data` via `list_project_data`, which keeps one implementation of the ISO/SAE 21434
/// risk math instead of a second one here that would drift. The envelope key is kept so
/// the metadata key remains in the versioned on-disk envelope for forward
/// compatibility; do not reintroduce a reader for it.
#[tauri::command(async)]
fn save_project(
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

// ---------------- Commands: files ----------------

#[tauri::command(async)]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    atomic_replace(Path::new(&path), content.as_bytes())
}

#[tauri::command(async)]
fn read_text_file(path: String, max_bytes: Option<u64>) -> Result<String, String> {
    use std::io::Read;
    let file = std::fs::File::open(&path).map_err(|e| format!("cannot read file: {e}"))?;
    let limit = max_bytes
        .unwrap_or(100 * 1024 * 1024)
        .min(100 * 1024 * 1024);
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot read file: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err(format!("File exceeds {} KiB", limit / 1024));
    }
    String::from_utf8(bytes).map_err(|e| format!("cannot read UTF-8 file: {e}"))
}

// The OOXML exports (report .docx, register .xlsx) arrive as byte arrays; the JSON IPC
// serializes a JS number array into this Vec<u8>. Files are small (registers and reports
// stay in the hundreds of KB), so no chunking is warranted.
// Writes go through atomic_replace: the save dialog may point at an existing file the
// user chose to overwrite, and a crash or full disk mid-write must not leave it truncated.
#[tauri::command(async)]
fn write_binary_file(path: String, data: Vec<u8>) -> Result<(), String> {
    atomic_replace(Path::new(&path), &data)
}

#[tauri::command(async)]
fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    std::fs::read(&path).map_err(|e| format!("cannot read file: {e}"))
}

// ---------------- AI streaming ----------------

fn openai_endpoint(base: &str) -> String {
    let b = base.trim_end_matches('/');
    if b.ends_with("/chat/completions") {
        b.to_string()
    } else if b.ends_with("/v1") {
        format!("{b}/chat/completions")
    } else {
        format!("{b}/v1/chat/completions")
    }
}

fn models_endpoint(base: &str) -> String {
    let b = base.trim_end_matches('/');
    if let Some(prefix) = b.strip_suffix("/chat/completions") {
        format!("{prefix}/models")
    } else if let Some(prefix) = b.strip_suffix("/messages") {
        format!("{prefix}/models")
    } else if b.ends_with("/v1") || b.ends_with("/openai/v1") || b.ends_with("/api/v1") {
        format!("{b}/models")
    } else {
        format!("{b}/v1/models")
    }
}

fn anthropic_endpoint(base: &str) -> String {
    let b = base.trim_end_matches('/');
    if b.ends_with("/messages") {
        b.to_string()
    } else if b.ends_with("/v1") {
        format!("{b}/messages")
    } else {
        format!("{b}/v1/messages")
    }
}

fn emit_token(app: &AppHandle, signal_id: &str, delta: &str) {
    let _ = app.emit(
        "ai:token",
        TokenEvent {
            signal_id: signal_id.to_string(),
            delta: delta.to_string(),
        },
    );
}

fn emit_status(app: &AppHandle, signal_id: &str, status: &str, message: Option<String>) {
    let _ = app.emit(
        "ai:status",
        StatusEvent {
            signal_id: signal_id.to_string(),
            status: status.to_string(),
            message,
        },
    );
}

#[tauri::command]
async fn ai_stream_chat(app: AppHandle, mut req: AiRequest) -> Result<(), String> {
    let base = req.provider.base_url.trim().to_string();
    let protocol = req.provider.protocol.clone();
    if protocol == "offline" || base.is_empty() || req.provider.model.trim().is_empty() {
        emit_status(
            &app,
            &req.signal_id,
            "error",
            Some("AI_NOT_CONFIGURED".into()),
        );
        return Ok(());
    }
    req.provider.api_key = match resolve_provider_api_key(
        &req.provider.id,
        &req.provider.api_key,
        req.provider.credential_stored,
        &OsSecretStore,
    ) {
        Ok(secret) => secret,
        Err(error) => {
            emit_status(&app, &req.signal_id, "error", Some(error));
            return Ok(());
        }
    };

    let mut system = if req.system_prompt.trim().is_empty() {
        DEFAULT_SYSTEM_PROMPT.to_string()
    } else {
        req.system_prompt.clone()
    };
    let mut chat_messages: Vec<serde_json::Value> = Vec::new();
    for m in &req.messages {
        if m.role == "system" {
            if !m.content.trim().is_empty() {
                system = m.content.clone();
            }
        } else {
            chat_messages.push(serde_json::json!({ "role": m.role, "content": m.content }));
        }
    }
    let mut openai_messages =
        vec![serde_json::json!({ "role": "system", "content": system.clone() })];
    openai_messages.extend(chat_messages.clone());

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .read_timeout(std::time::Duration::from_secs(900))
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    emit_status(&app, &req.signal_id, "connecting", None);

    // ---------- Ollama (native NDJSON API) ----------
    if protocol == "ollama" {
        let url = format!("{}/api/chat", base.trim_end_matches('/'));
        let body = serde_json::json!({
            "model": req.provider.model,
            "messages": openai_messages,
            "stream": true,
            "options": {
                "temperature": req.temperature,
                "num_predict": req.max_tokens.unwrap_or(4096)
            },
            "keep_alive": "5m",
        });
        let resp = match client.post(&url).json(&body).send().await {
            Ok(r) => r,
            Err(e) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "error",
                    Some(format!("cannot reach Ollama at {url}: {e}")),
                );
                return Ok(());
            }
        };
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some(format!(
                    "Ollama returned {}: {}",
                    status,
                    truncate(&text, 400)
                )),
            );
            return Ok(());
        }
        emit_status(&app, &req.signal_id, "streaming", None);
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            let chunk = match chunk {
                Ok(c) => c,
                Err(e) => {
                    emit_status(
                        &app,
                        &req.signal_id,
                        "error",
                        Some(format!("stream error: {e}")),
                    );
                    return Ok(());
                }
            };
            buf.extend_from_slice(&chunk);
            while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
                let line: Vec<u8> = buf.drain(..=pos).collect();
                let line = String::from_utf8_lossy(&line).trim().to_string();
                if line.is_empty() {
                    continue;
                }
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) {
                    if v.get("done").and_then(|d| d.as_bool()).unwrap_or(false) {
                        break;
                    }
                    if let Some(content) = v.pointer("/message/content").and_then(|c| c.as_str()) {
                        emit_token(&app, &req.signal_id, content);
                    }
                }
            }
        }
        emit_status(&app, &req.signal_id, "done", None);
        return Ok(());
    }

    // ---------- Anthropic Messages API (SSE) ----------
    if protocol == "anthropic" {
        if req.provider.api_key.trim().is_empty() {
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some("API key is required for Anthropic".into()),
            );
            return Ok(());
        }
        let url = anthropic_endpoint(&base);
        let body = serde_json::json!({
            "model": req.provider.model,
            "system": system,
            "messages": chat_messages,
            "stream": true,
            "temperature": req.temperature,
            "max_tokens": req.max_tokens.unwrap_or(4096),
        });
        let resp = match client
            .post(&url)
            .header("x-api-key", req.provider.api_key.trim())
            .header("anthropic-version", "2023-06-01")
            .json(&body)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "error",
                    Some(format!("cannot reach Anthropic: {error}")),
                );
                return Ok(());
            }
        };
        let status = resp.status();
        if !status.is_success() {
            let text = truncate(&resp.text().await.unwrap_or_default(), 400);
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some(format!("Anthropic returned {status}: {text}")),
            );
            return Ok(());
        }
        emit_status(&app, &req.signal_id, "streaming", None);
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(error) => {
                    emit_status(
                        &app,
                        &req.signal_id,
                        "error",
                        Some(format!("stream error: {error}")),
                    );
                    return Ok(());
                }
            }
            while let Some(pos) = buf.iter().position(|&byte| byte == b'\n') {
                let line: Vec<u8> = buf.drain(..=pos).collect();
                let line = String::from_utf8_lossy(&line).trim().to_string();
                let Some(payload) = line.strip_prefix("data:").map(str::trim) else {
                    continue;
                };
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(payload) {
                    if value.get("type").and_then(|item| item.as_str()) == Some("error") {
                        let message = value
                            .pointer("/error/message")
                            .and_then(|item| item.as_str())
                            .unwrap_or("Anthropic stream error");
                        emit_status(&app, &req.signal_id, "error", Some(truncate(message, 400)));
                        return Ok(());
                    }
                    if let Some(delta) = value.pointer("/delta/text").and_then(|item| item.as_str())
                    {
                        emit_token(&app, &req.signal_id, delta);
                    }
                    if value.get("type").and_then(|item| item.as_str()) == Some("message_stop") {
                        emit_status(&app, &req.signal_id, "done", None);
                        return Ok(());
                    }
                }
            }
        }
        emit_status(&app, &req.signal_id, "done", None);
        return Ok(());
    }

    // ---------- Google Gemini generateContent API (SSE) ----------
    if protocol == "gemini" {
        if req.provider.api_key.trim().is_empty() {
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some("API key is required for Gemini".into()),
            );
            return Ok(());
        }
        let model = req.provider.model.trim().trim_start_matches("models/");
        let url = format!(
            "{}/models/{}:streamGenerateContent",
            base.trim_end_matches('/'),
            model
        );
        let contents: Vec<serde_json::Value> = chat_messages
            .iter()
            .filter_map(|message| {
                let role = message.get("role")?.as_str()?;
                let text = message.get("content")?.as_str()?;
                Some(serde_json::json!({
                    "role": if role == "assistant" { "model" } else { "user" },
                    "parts": [{ "text": text }]
                }))
            })
            .collect();
        let body = serde_json::json!({
            "systemInstruction": { "parts": [{ "text": system }] },
            "contents": contents,
            "generationConfig": {
                "temperature": req.temperature,
                "maxOutputTokens": req.max_tokens.unwrap_or(4096)
            }
        });
        let resp = match client
            .post(&url)
            .query(&[("alt", "sse"), ("key", req.provider.api_key.trim())])
            .json(&body)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "error",
                    Some(format!("cannot reach Gemini: {}", error.without_url())),
                );
                return Ok(());
            }
        };
        let status = resp.status();
        if !status.is_success() {
            let text = truncate(&resp.text().await.unwrap_or_default(), 400);
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some(format!("Gemini returned {status}: {text}")),
            );
            return Ok(());
        }
        emit_status(&app, &req.signal_id, "streaming", None);
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(error) => {
                    emit_status(
                        &app,
                        &req.signal_id,
                        "error",
                        Some(format!("stream error: {error}")),
                    );
                    return Ok(());
                }
            }
            while let Some(pos) = buf.iter().position(|&byte| byte == b'\n') {
                let line: Vec<u8> = buf.drain(..=pos).collect();
                let line = String::from_utf8_lossy(&line).trim().to_string();
                let Some(payload) = line.strip_prefix("data:").map(str::trim) else {
                    continue;
                };
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(payload) {
                    if let Some(message) = value
                        .pointer("/error/message")
                        .and_then(|item| item.as_str())
                    {
                        emit_status(&app, &req.signal_id, "error", Some(truncate(message, 400)));
                        return Ok(());
                    }
                    if let Some(parts) = value
                        .pointer("/candidates/0/content/parts")
                        .and_then(|item| item.as_array())
                    {
                        for part in parts {
                            if let Some(delta) = part.get("text").and_then(|item| item.as_str()) {
                                emit_token(&app, &req.signal_id, delta);
                            }
                        }
                    }
                }
            }
        }
        emit_status(&app, &req.signal_id, "done", None);
        return Ok(());
    }

    // ---------- OpenAI-compatible (SSE) ----------
    let url = openai_endpoint(&base);
    let mut body = serde_json::json!({
        "model": req.provider.model,
        "messages": openai_messages,
        "stream": true,
        "temperature": req.temperature,
    });
    if let Some(mt) = req.max_tokens {
        body["max_tokens"] = serde_json::json!(mt);
    }
    let mut builder = client.post(&url).json(&body);
    if !req.provider.api_key.trim().is_empty() {
        builder = builder.bearer_auth(req.provider.api_key.trim());
    }
    let resp = match builder.send().await {
        Ok(r) => r,
        Err(e) => {
            emit_status(
                &app,
                &req.signal_id,
                "error",
                Some(format!("cannot reach endpoint {url}: {e}")),
            );
            return Ok(());
        }
    };
    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        emit_status(
            &app,
            &req.signal_id,
            "error",
            Some(format!(
                "endpoint returned {}: {}",
                status,
                truncate(&text, 400)
            )),
        );
        return Ok(());
    }
    emit_status(&app, &req.signal_id, "streaming", None);
    let mut stream = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "error",
                    Some(format!("stream error: {e}")),
                );
                return Ok(());
            }
        };
        buf.extend_from_slice(&chunk);
        while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line).trim().to_string();
            if let Some(rest) = line.strip_prefix("data:") {
                let payload = rest.trim();
                if payload == "[DONE]" {
                    emit_status(&app, &req.signal_id, "done", None);
                    return Ok(());
                }
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(payload) {
                    if let Some(err) = v.get("error") {
                        emit_status(
                            &app,
                            &req.signal_id,
                            "error",
                            Some(truncate(&err.to_string(), 400)),
                        );
                        return Ok(());
                    }
                    if let Some(delta) = v
                        .pointer("/choices/0/delta/content")
                        .and_then(|c| c.as_str())
                    {
                        emit_token(&app, &req.signal_id, delta);
                    }
                }
            }
        }
    }
    emit_status(&app, &req.signal_id, "done", None);
    Ok(())
}

#[tauri::command]
async fn test_provider(mut provider: AiProviderConfig) -> Result<serde_json::Value, String> {
    if provider.protocol == "offline" || provider.base_url.trim().is_empty() {
        return Err("AI_NOT_CONFIGURED".into());
    }
    provider.api_key = resolve_provider_api_key(
        &provider.id,
        &provider.api_key,
        provider.credential_stored,
        &OsSecretStore,
    )?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let started = std::time::Instant::now();

    if provider.protocol == "ollama" {
        let url = format!("{}/api/tags", provider.base_url.trim_end_matches('/'));
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("cannot reach Ollama: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Ollama returned {}", resp.status()));
        }
        let v: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("bad response: {e}"))?;
        let models: Vec<String> = v
            .get("models")
            .and_then(|m| m.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|m| {
                        m.get("name")
                            .and_then(|n| n.as_str())
                            .map(|s| s.to_string())
                    })
                    .collect()
            })
            .unwrap_or_default();
        return Ok(serde_json::json!({
            "ok": true,
            "latencyMs": started.elapsed().as_millis(),
            "models": models,
            "detail": format!("Ollama reachable, {} model(s) available", models.len()),
        }));
    }

    if provider.protocol == "gemini" {
        if provider.api_key.trim().is_empty() {
            return Err("API key is required to discover Gemini models".into());
        }
        let url = format!("{}/models", provider.base_url.trim_end_matches('/'));
        let resp = client
            .get(&url)
            .query(&[("key", provider.api_key.trim())])
            .send()
            .await
            .map_err(|e| format!("cannot reach Gemini: {}", e.without_url()))?;
        let status = resp.status();
        if !status.is_success() {
            let text = truncate(&resp.text().await.unwrap_or_default(), 300);
            return Err(format!("Gemini returned {status}: {text}"));
        }
        let value: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("bad response: {e}"))?;
        let models: Vec<String> = value
            .get("models")
            .and_then(|item| item.as_array())
            .map(|items| {
                items
                    .iter()
                    .filter(|item| {
                        item.get("supportedGenerationMethods")
                            .and_then(|methods| methods.as_array())
                            .map(|methods| {
                                methods
                                    .iter()
                                    .any(|method| method.as_str() == Some("generateContent"))
                            })
                            .unwrap_or(true)
                    })
                    .filter_map(|item| item.get("name").and_then(|name| name.as_str()))
                    .map(|name| name.trim_start_matches("models/").to_string())
                    .collect()
            })
            .unwrap_or_default();
        return Ok(serde_json::json!({
            "ok": true,
            "latencyMs": started.elapsed().as_millis(),
            "models": models,
            "detail": format!("Gemini reachable, {} generation model(s) available", models.len()),
        }));
    }

    if provider.protocol == "anthropic" && provider.api_key.trim().is_empty() {
        return Err("API key is required to discover Anthropic models".into());
    }

    let url = models_endpoint(&provider.base_url);
    let mut builder = client.get(&url);
    if provider.protocol == "anthropic" {
        builder = builder
            .header("x-api-key", provider.api_key.trim())
            .header("anthropic-version", "2023-06-01");
    } else if !provider.api_key.trim().is_empty() {
        builder = builder.bearer_auth(provider.api_key.trim());
    }
    let resp = builder
        .send()
        .await
        .map_err(|e| format!("cannot reach endpoint: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        let text = truncate(&resp.text().await.unwrap_or_default(), 300);
        return Err(format!("endpoint returned {}: {text}", status));
    }
    let value: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("bad response: {e}"))?;
    let models: Vec<String> = value
        .get("data")
        .and_then(|item| item.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    item.get("id")
                        .and_then(|id| id.as_str())
                        .map(str::to_string)
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(serde_json::json!({
        "ok": true,
        "latencyMs": started.elapsed().as_millis(),
        "models": models,
        "detail": format!("{} reachable, {} model(s) available", provider.name, models.len()),
    }))
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}

// ---------------- Live OSV advisory fetch ----------------

// Sequential, capped purl list for a daily advisory fetch: one request per component, 15 s
// timeout each, transport only (raw JSON bodies back; every interpretation happens in TS).
const OSV_QUERY_URL: &str = "https://api.osv.dev/v1/query";
const OSV_MAX_PURLS: usize = 100;
const OSV_MAX_PAGES: usize = 3;

#[derive(serde::Serialize)]
struct OsvFetchResult {
    purl: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// Deduplicates and shape-checks purls, refusing a batch above the cap with a plain sentence
/// naming the count — a huge SBOM is a batching problem, not a browser-side daily fetch.
fn sanitize_purls(purls: Vec<String>) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<String> = Vec::new();
    for purl in purls.into_iter().map(|p| p.trim().to_string()) {
        if purl.is_empty() || !seen.insert(purl.clone()) {
            continue;
        }
        if !purl.starts_with("pkg:") {
            return Err(format!("not a package url: {purl}"));
        }
        out.push(purl);
    }
    if out.len() > OSV_MAX_PURLS {
        return Err(format!(
            "{} components exceed the {}-component live-fetch limit; import an OSV export instead",
            out.len(),
            OSV_MAX_PURLS
        ));
    }
    Ok(out)
}

#[tauri::command]
async fn fetch_osv_advisories(purls: Vec<String>) -> Result<Vec<OsvFetchResult>, String> {
    let purls = sanitize_purls(purls)?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let mut results = Vec::with_capacity(purls.len());
    for purl in purls {
        let client = &client;
        let result = osv_fetch_one(purl, |payload| async move {
            let response = client.post(OSV_QUERY_URL).json(&payload).send().await;
            match response {
                Ok(resp) if resp.status().is_success() => match resp.text().await {
                    Ok(body) => serde_json::from_str::<serde_json::Value>(&body)
                        .map_err(|e| format!("cannot parse OSV response: {e}")),
                    Err(e) => Err(format!("cannot read body: {e}")),
                },
                Ok(resp) => Err(format!("OSV returned {}", resp.status())),
                Err(e) => Err(format!("cannot reach OSV: {e}")),
            }
        })
        .await;
        results.push(result);
    }
    Ok(results)
}

/// Fetches one purl's advisories by pulling query pages through `fetch_page` (a POST to
/// OSV_QUERY_URL in production), merging every page's vulns into one body so the TS
/// contract stays one-result-per-purl. OSV paginates long package histories with
/// `next_page_token`; a token still pending after OSV_MAX_PAGES pages means the history
/// is incomplete — that is refused with an error naming the cap, never returned as a
/// successful, silently truncated fetch.
async fn osv_fetch_one<F, Fut>(purl: String, mut fetch_page: F) -> OsvFetchResult
where
    F: FnMut(serde_json::Value) -> Fut,
    Fut: Future<Output = Result<serde_json::Value, String>>,
{
    let mut vulns: Vec<serde_json::Value> = Vec::new();
    let mut page_token: Option<String> = None;
    for _page in 0..OSV_MAX_PAGES {
        let mut payload = serde_json::json!({ "package": { "purl": &purl } });
        if let Some(token) = &page_token {
            payload["page_token"] = serde_json::json!(token);
        }
        let page = match fetch_page(payload).await {
            Ok(page) => page,
            Err(error) => {
                return OsvFetchResult {
                    purl,
                    ok: false,
                    body: None,
                    error: Some(error),
                }
            }
        };
        if let Some(page_vulns) = page.get("vulns").and_then(|v| v.as_array()) {
            vulns.extend(page_vulns.iter().cloned());
        }
        page_token = page
            .get("next_page_token")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        if page_token.is_none() {
            break;
        }
    }
    if page_token.is_some() {
        return OsvFetchResult {
            purl,
            ok: false,
            body: None,
            error: Some(format!(
                "OSV pagination limit reached ({OSV_MAX_PAGES} pages); the package history \
                 is incomplete — narrow the query or raise OSV_MAX_PAGES"
            )),
        };
    }
    OsvFetchResult {
        purl,
        ok: true,
        body: Some(osv_pages_to_document(&vulns)),
        error: None,
    }
}

/// One OSV query-response document per purl: `{"vulns":[…]}` — the shape the TS merge expects.
fn osv_pages_to_document(vulns: &[serde_json::Value]) -> String {
    serde_json::json!({ "vulns": vulns }).to_string()
}

// NVD CVE feed, same transport-only posture: sequential, one results page per CPE (we ask
// for 50 records and say so in the UI), 1 s spacing to respect the no-key rate limit, plain
// per-CPE error sentences back.
const NVD_CVES_URL: &str = "https://services.nvd.nist.gov/rest/json/cves/2.0";
const NVD_MAX_CPES: usize = 50;

#[derive(serde::Serialize)]
struct NvdFetchResult {
    cpe: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// Deduplicates and shape-checks CPEs (2.3 or 2.2 prefixed), refusing a batch above the cap.
fn sanitize_cpes(cpes: Vec<String>) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<String> = Vec::new();
    for cpe in cpes.into_iter().map(|c| c.trim().to_string()) {
        if cpe.is_empty() || !seen.insert(cpe.clone()) {
            continue;
        }
        if !(cpe.starts_with("cpe:2.") || cpe.starts_with("cpe:/")) {
            return Err(format!("not a CPE: {cpe}"));
        }
        out.push(cpe);
    }
    if out.len() > NVD_MAX_CPES {
        return Err(format!(
            "{} components exceed the {}-component live-fetch limit; import an NVD export instead",
            out.len(),
            NVD_MAX_CPES
        ));
    }
    Ok(out)
}

#[tauri::command]
async fn fetch_nvd_advisories(cpes: Vec<String>) -> Result<Vec<NvdFetchResult>, String> {
    let cpes = sanitize_cpes(cpes)?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let mut results = Vec::with_capacity(cpes.len());
    for (index, cpe) in cpes.into_iter().enumerate() {
        if index > 0 {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
        let url = format!(
            "{NVD_CVES_URL}?cpeName={}&resultsPerPage=50",
            urlencode(&cpe)
        );
        let response = client.get(&url).send().await;
        let result = match response {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(body) => NvdFetchResult {
                    cpe,
                    ok: true,
                    body: Some(body),
                    error: None,
                },
                Err(e) => NvdFetchResult {
                    cpe,
                    ok: false,
                    body: None,
                    error: Some(format!("cannot read body: {e}")),
                },
            },
            Ok(resp) => NvdFetchResult {
                cpe,
                ok: false,
                body: None,
                error: Some(format!(
                    "NVD returned {} (rate limits apply without an API key)",
                    resp.status()
                )),
            },
            Err(e) => NvdFetchResult {
                cpe,
                ok: false,
                body: None,
                error: Some(format!("cannot reach NVD: {e}")),
            },
        };
        results.push(result);
    }
    Ok(results)
}

/// Percent-encoding for the query string (CPEs contain `:` and `*`).
fn urlencode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

// ---------------- App entry ----------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(feature = "desktop-tests")]
    let isolated_root = desktop_tests::IsolatedRoot::from_environment(&context.config().identifier)
        .expect("refusing to start desktop tests without verified storage isolation");
    let builder = tauri::Builder::default();
    #[cfg(feature = "desktop-tests")]
    let builder = builder
        .manage(isolated_root)
        .plugin(tauri_plugin_wdio_webdriver::init());
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(|app| {
            let menu = tauri::menu::Menu::default(app)?;
            // Cocoa's predefined Quit terminates without a window-close event. Keep
            // the native menu, but route Cmd-Q through the frontend save handler.
            if let Some(tauri::menu::MenuItemKind::Submenu(application)) = menu.items()?.first() {
                if let Some(tauri::menu::MenuItemKind::Predefined(quit)) =
                    application.items()?.last()
                {
                    let title = quit.text()?;
                    application.remove(quit)?;
                    application.append(&tauri::menu::MenuItem::with_id(
                        app,
                        "quit-after-saving",
                        title,
                        true,
                        Some("CmdOrCtrl+Q"),
                    )?)?;
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "quit-after-saving" {
                if let Some(window) = app.get_webview_window("main") {
                    if let Err(error) = window.close() {
                        eprintln!("cannot request window close: {error}");
                    }
                }
            }
        });
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            #[cfg(feature = "desktop-tests")]
            desktop_tests::desktop_test_info,
            load_settings,
            save_settings,
            list_project_data,
            load_project,
            stored_project_exists,
            save_project,
            project_trash::trash_project,
            project_trash::list_trashed_projects,
            project_trash::restore_trashed_project,
            project_trash::purge_trashed_project,
            write_text_file,
            read_text_file,
            write_binary_file,
            read_binary_file,
            fetch_osv_advisories,
            fetch_nvd_advisories,
            ai_stream_chat,
            test_provider,
        ])
        .run(context)
        .expect("error while running tauri application");
}

#[cfg(test)]
mod storage_tests {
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
    fn write_binary_file_round_trips_bytes() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("register.xlsx");
        // Bytes that would be corrupted by any text-encoding round trip.
        let data: Vec<u8> = vec![0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80, 0x7f, 0x00];
        write_binary_file(path.to_str().unwrap().to_string(), data.clone()).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), data);
    }

    #[test]
    fn sanitize_purls_dedupes_and_rejects_oversized_batches() {
        assert_eq!(
            sanitize_purls(vec![
                " pkg:a/b@1 ".into(),
                "pkg:a/b@1".into(),
                "pkg:c/d@2".into()
            ])
            .unwrap(),
            vec!["pkg:a/b@1".to_string(), "pkg:c/d@2".to_string()]
        );
        assert!(sanitize_purls(vec!["https://example.com".into()]).is_err());
        let oversized: Vec<String> = (0..101).map(|i| format!("pkg:a/b@{i}")).collect();
        let message = sanitize_purls(oversized).unwrap_err();
        assert!(message.contains("exceed the 100-component"));
    }

    #[test]
    fn read_binary_file_returns_the_written_bytes() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("import.xlsx");
        let data: Vec<u8> = vec![0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10];
        std::fs::write(&path, &data).unwrap();
        assert_eq!(
            read_binary_file(path.to_str().unwrap().to_string()).unwrap(),
            data
        );
    }
}
#[cfg(test)]
mod advisory_transport_tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires the live OSV service; run explicitly for transport verification"]
    async fn live_osv_transport_returns_advisories() {
        let results = fetch_osv_advisories(vec!["pkg:npm/lodash@4.17.20".into()])
            .await
            .unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].ok, "{:?}", results[0].error);
        let body: serde_json::Value =
            serde_json::from_str(results[0].body.as_ref().unwrap()).unwrap();
        assert!(!body["vulns"].as_array().unwrap().is_empty());
        println!(
            "OSV live transport: {} advisories",
            body["vulns"].as_array().unwrap().len()
        );
    }

    #[tokio::test]
    #[ignore = "requires the live NVD service; run explicitly for transport verification"]
    async fn live_nvd_transport_returns_advisories() {
        let results =
            fetch_nvd_advisories(vec!["cpe:2.3:a:apache:log4j:2.14.1:*:*:*:*:*:*:*".into()])
                .await
                .unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].ok, "{:?}", results[0].error);
        let body: serde_json::Value =
            serde_json::from_str(results[0].body.as_ref().unwrap()).unwrap();
        assert!(!body["vulnerabilities"].as_array().unwrap().is_empty());
        println!(
            "NVD live transport: {} advisories",
            body["vulnerabilities"].as_array().unwrap().len()
        );
    }

    #[test]
    fn osv_pages_merge_into_one_document_per_purl() {
        let vulns = vec![
            serde_json::json!({"id": "GHSA-1"}),
            serde_json::json!({"id": "GHSA-2"}),
        ];
        let document = osv_pages_to_document(&vulns);
        let parsed: serde_json::Value = serde_json::from_str(&document).unwrap();
        assert_eq!(parsed["vulns"].as_array().unwrap().len(), 2);
        assert!(osv_pages_to_document(&[]).contains("\"vulns\":[]"));
    }

    #[tokio::test]
    async fn osv_pagination_cap_fails_instead_of_truncating_silently() {
        // An endpoint that always answers with another page token never lets the page
        // loop finish: hitting the cap must surface as ok:false with the truncation
        // error, not a successful body holding only the first pages of vulns.
        let requests = std::cell::Cell::new(0usize);
        let result = osv_fetch_one("pkg:npm/ever-paginating@1.0.0".into(), |payload| {
            assert!(payload["package"]["purl"]
                .as_str()
                .unwrap()
                .starts_with("pkg:npm/"));
            let follow_up = requests.get() > 0;
            requests.set(requests.get() + 1);
            assert_eq!(
                payload["page_token"].as_str(),
                if follow_up { Some("keep-going") } else { None }
            );
            async move {
                Ok::<serde_json::Value, String>(serde_json::json!(
                    { "vulns": [{ "id": "GHSA-endless" }], "next_page_token": "keep-going" }
                ))
            }
        })
        .await;
        assert_eq!(
            requests.get(),
            OSV_MAX_PAGES,
            "the page loop must stop at the cap"
        );
        assert!(!result.ok);
        assert!(result.body.is_none());
        let error = result.error.as_deref().unwrap();
        assert!(
            error.contains("OSV pagination limit reached (3 pages)"),
            "{error}"
        );
        assert!(
            error.contains("the package history is incomplete"),
            "{error}"
        );
    }

    #[tokio::test]
    async fn osv_pages_follow_the_token_until_it_runs_out() {
        // Token on the first page only: both pages merge into one document and the
        // fetch succeeds — the cap only fires while a token is still pending.
        let remaining = std::cell::Cell::new(2usize);
        let result = osv_fetch_one("pkg:npm/paged@2.0.0".into(), |payload| {
            let first = remaining.get() == 2;
            remaining.set(remaining.get() - 1);
            assert_eq!(
                payload["page_token"].as_str(),
                if first { None } else { Some("page-2") }
            );
            let page = if first {
                serde_json::json!(
                    { "vulns": [{ "id": "GHSA-1" }], "next_page_token": "page-2" }
                )
            } else {
                serde_json::json!({ "vulns": [{ "id": "GHSA-2" }, { "id": "GHSA-3" }] })
            };
            async move { Ok::<serde_json::Value, String>(page) }
        })
        .await;
        assert!(result.ok, "{:?}", result.error);
        let body: serde_json::Value =
            serde_json::from_str(result.body.as_deref().unwrap()).unwrap();
        let ids: Vec<&str> = body["vulns"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, vec!["GHSA-1", "GHSA-2", "GHSA-3"]);
    }

    #[test]
    fn sanitize_cpes_dedupes_and_rejects_non_cpes() {
        let cleaned = sanitize_cpes(vec![
            "cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:*".into(),
            " cpe:2.3:a:mbedtls:mbedtls:3.2.1:*:*:*:*:*:*:* ".into(),
            "cpe:/a:mbedtls:mbedtls:3.2.1".into(),
        ])
        .unwrap();
        assert_eq!(cleaned.len(), 2);
        assert!(sanitize_cpes(vec!["pkg:golang/golang.org/x/crypto".into()]).is_err());
    }

    #[test]
    fn urlencode_encodes_reserved_characters() {
        assert_eq!(
            urlencode("cpe:2.3:a:*:mbedtls:3.2.1"),
            "cpe%3A2.3%3Aa%3A%2A%3Ambedtls%3A3.2.1"
        );
    }
}

#[cfg(test)]
mod helper_tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    #[test]
    fn openai_endpoint_normalizes_base_urls() {
        assert_eq!(
            openai_endpoint("https://api.openai.com"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            openai_endpoint("https://api.openai.com/"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            openai_endpoint("https://api.openai.com/v1"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            openai_endpoint("https://gateway.example.com/v1/chat/completions"),
            "https://gateway.example.com/v1/chat/completions"
        );
        assert_eq!(
            openai_endpoint("http://localhost:11434/v1"),
            "http://localhost:11434/v1/chat/completions"
        );
    }

    #[test]
    fn models_endpoint_normalizes_openai_and_anthropic_bases() {
        assert_eq!(
            models_endpoint("https://api.openai.com"),
            "https://api.openai.com/v1/models"
        );
        assert_eq!(
            models_endpoint("https://api.openai.com/v1"),
            "https://api.openai.com/v1/models"
        );
        assert_eq!(
            models_endpoint("https://api.openai.com/v1/chat/completions"),
            "https://api.openai.com/v1/models"
        );
        assert_eq!(
            models_endpoint("https://api.anthropic.com/v1/messages"),
            "https://api.anthropic.com/v1/models"
        );
        assert_eq!(
            models_endpoint("https://example.com/openai/v1"),
            "https://example.com/openai/v1/models"
        );
        assert_eq!(
            models_endpoint("https://example.com/api/v1/"),
            "https://example.com/api/v1/models"
        );
    }

    #[test]
    fn anthropic_endpoint_normalizes_base_urls() {
        assert_eq!(
            anthropic_endpoint("https://api.anthropic.com"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            anthropic_endpoint("https://api.anthropic.com/v1"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            anthropic_endpoint("https://api.anthropic.com/v1/messages"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            anthropic_endpoint("https://gateway.example.com/v1/messages/"),
            "https://gateway.example.com/v1/messages"
        );
    }

    #[test]
    fn truncate_limits_characters_without_splitting_utf8() {
        assert_eq!(truncate("hello", 10), "hello");
        assert_eq!(truncate("hello world", 5), "hello…");
        assert_eq!(truncate("héllo wörld", 5), "héllo…");
        assert_eq!(truncate("abc", 3), "abc");
        assert_eq!(truncate("abcd", 3), "abc…");
        assert_eq!(truncate("", 0), "");
    }

    #[test]
    fn schema_version_accepts_legacy_and_rejects_unknown_or_mistyped() {
        // Legacy documents without an explicit version predate the envelope.
        assert!(validate_schema_version(&json!({"data": {}})).is_ok());
        assert!(validate_schema_version(&json!({"schemaVersion": STORAGE_SCHEMA_VERSION})).is_ok());

        let future = validate_schema_version(&json!({"schemaVersion": STORAGE_SCHEMA_VERSION + 1}))
            .unwrap_err();
        assert!(
            future.contains(&STORAGE_SCHEMA_VERSION.to_string()),
            "{future}"
        );

        // A version that is not an integer is rejected, not treated as legacy.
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
        let filename = path.to_str().unwrap().to_string();
        assert_eq!(read_text_file(filename.clone(), Some(4)).unwrap(), "éé");
        assert!(read_text_file(filename.clone(), Some(3))
            .unwrap_err()
            .contains("exceeds"));
        std::fs::write(&path, [0xff]).unwrap();
        assert!(read_text_file(filename, Some(4))
            .unwrap_err()
            .contains("UTF-8"));
    }

    #[test]
    fn write_and_read_text_file_round_trip() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("report.txt");
        let content = "hello\nworld";
        write_text_file(path.to_str().unwrap().to_string(), content.to_string()).unwrap();
        assert_eq!(
            read_text_file(path.to_str().unwrap().to_string(), None).unwrap(),
            content
        );
    }
}
