// TARA Agent — Rust backend
// ISO/SAE 21434 threat analysis & risk assessment desktop app.
// Responsibilities: project persistence (JSON in app data dir), AI provider
// streaming (OpenAI-compatible, Anthropic, Gemini, and Ollama), settings, file export.
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};

const DEFAULT_SYSTEM_PROMPT: &str = "You are TARA Agent, an expert automotive cybersecurity analyst specialising in ISO/SAE 21434 Threat Analysis and Risk Assessment. Answer precisely, using automotive domain terminology (ECU, CAN, Ethernet, OTA, HSM, secure boot, etc.). When asked for structured data, reply with valid JSON only.";

// ---------------- Settings ----------------

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub base_url: String,
    pub api_key: String,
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
pub struct ProjectMeta {
    pub id: String,
    pub name: String,
    pub updated_at: String,
    pub item_count: u64,
    pub description: String,
    pub vehicle_type: String,
    pub asset_count: u64,
    pub threat_count: u64,
    pub attack_path_count: u64,
    pub mitigation_count: u64,
    pub high_risk_count: u64,
    pub critical_risk_count: u64,
    pub open_treatment_count: u64,
    pub readiness_score: u64,
    pub next_action: String,
}

// ---------------- helpers ----------------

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
    let mut name = id.to_string();
    if !name.ends_with(".tara.json") {
        name.push_str(".tara.json");
    }
    Ok(projects_dir(app)?.join(name))
}

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_dir(app)?.join("settings.json"))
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
            "model": "Automotive threat knowledge base",
            "enabled": true,
            "priority": 999,
            "tags": ["offline", "private", "automotive"]
        }],
        "temperature": 0.4,
        "systemPrompt": ""
    })
}

#[tauri::command]
fn load_settings(app: AppHandle) -> serde_json::Value {
    match settings_file(&app).and_then(|p| {
        std::fs::read_to_string(p)
            .map_err(|e| e.to_string())
            .and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
    }) {
        Ok(s) => s,
        Err(_) => default_settings_value(),
    }
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: serde_json::Value) -> Result<(), String> {
    let p = settings_file(&app)?;
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(p, json).map_err(|e| e.to_string())
}

// ---------------- Commands: projects ----------------

#[tauri::command]
fn list_projects(app: AppHandle) -> Result<Vec<ProjectMeta>, String> {
    let dir = projects_dir(&app)?;
    let mut out = Vec::new();
    let entries = std::fs::read_dir(&dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(&path) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                let meta = v.get("meta").cloned().unwrap_or_default();
                let data = v.get("data").cloned().unwrap_or_default();
                let id = meta
                    .get("id")
                    .and_then(|x| x.as_str())
                    .unwrap_or("unknown")
                    .to_string();
                let name = meta
                    .get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("Untitled project")
                    .to_string();
                let updated_at = meta
                    .get("updatedAt")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let description = meta
                    .get("description")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let vehicle_type = meta
                    .get("vehicleType")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let item_count = data
                    .get("items")
                    .and_then(|x| x.as_array())
                    .map(|a| a.len() as u64)
                    .unwrap_or(0);
                out.push(ProjectMeta {
                    id,
                    name,
                    updated_at,
                    item_count,
                    description,
                    vehicle_type,
                    asset_count: meta.get("assetCount").and_then(|x| x.as_u64()).unwrap_or(0),
                    threat_count: meta
                        .get("threatCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    attack_path_count: meta
                        .get("attackPathCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    mitigation_count: meta
                        .get("mitigationCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    high_risk_count: meta
                        .get("highRiskCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    critical_risk_count: meta
                        .get("criticalRiskCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    open_treatment_count: meta
                        .get("openTreatmentCount")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    readiness_score: meta
                        .get("readinessScore")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0),
                    next_action: meta
                        .get("nextAction")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                });
            }
        }
    }
    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(out)
}

#[tauri::command]
fn list_project_data(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    // Returns the stored `data` blob for every project, so the frontend can derive
    // ProjectMeta itself.
    //
    // `list_projects` above returns the `meta` blob that was written at save time, and
    // several of its fields -- highRiskCount, criticalRiskCount, openTreatmentCount,
    // readinessScore, nextAction -- are now a function of the user's attack-feasibility
    // aggregation method, which they can change at any time. A meta written under one
    // method and read under another is simply wrong, and the dashboard would total a
    // mixture of both across projects.
    //
    // Recomputing here would mean a second implementation of the ISO/SAE 21434 risk
    // math in Rust, which would drift from engine.ts. Handing back the data instead
    // keeps exactly one implementation and makes the desktop path behave the same as
    // the browser fallback, which already recomputes from stored project data.
    let dir = projects_dir(&app)?;
    let mut out = Vec::new();
    let entries = std::fs::read_dir(&dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(&path) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                if let Some(data) = v.get("data") {
                    out.push(data.clone());
                }
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn load_project(app: AppHandle, id: String) -> Result<serde_json::Value, String> {
    let p = project_file(&app, &id)?;
    let text = std::fs::read_to_string(&p).map_err(|e| format!("cannot read project: {e}"))?;
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    Ok(v.get("data").cloned().unwrap_or(v))
}

#[tauri::command]
fn save_project(
    app: AppHandle,
    id: String,
    meta: serde_json::Value,
    data: serde_json::Value,
) -> Result<(), String> {
    let p = project_file(&app, &id)?;
    let doc = serde_json::json!({ "meta": meta, "data": data });
    let json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    std::fs::write(p, json).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_project(app: AppHandle, id: String) -> Result<(), String> {
    let p = project_file(&app, &id)?;
    if p.exists() {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------------- Commands: files ----------------

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| format!("cannot write file: {e}"))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("cannot read file: {e}"))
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
async fn ai_stream_chat(app: AppHandle, req: AiRequest) -> Result<(), String> {
    let base = req.provider.base_url.trim().to_string();
    let protocol = req.provider.protocol.as_str();
    if protocol == "offline" || base.is_empty() || req.provider.model.trim().is_empty() {
        emit_status(&app, &req.signal_id, "error", Some("AI_NOT_CONFIGURED".into()));
        return Ok(());
    }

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
                Some(format!("Ollama returned {}: {}", status, truncate(&text, 400))),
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
                    emit_status(&app, &req.signal_id, "error", Some(format!("stream error: {e}")));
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
                    if let Some(content) = v
                        .pointer("/message/content")
                        .and_then(|c| c.as_str())
                    {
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
            emit_status(&app, &req.signal_id, "error", Some("API key is required for Anthropic".into()));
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
                emit_status(&app, &req.signal_id, "error", Some(format!("cannot reach Anthropic: {error}")));
                return Ok(());
            }
        };
        let status = resp.status();
        if !status.is_success() {
            let text = truncate(&resp.text().await.unwrap_or_default(), 400);
            emit_status(&app, &req.signal_id, "error", Some(format!("Anthropic returned {status}: {text}")));
            return Ok(());
        }
        emit_status(&app, &req.signal_id, "streaming", None);
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(error) => {
                    emit_status(&app, &req.signal_id, "error", Some(format!("stream error: {error}")));
                    return Ok(());
                }
            }
            while let Some(pos) = buf.iter().position(|&byte| byte == b'\n') {
                let line: Vec<u8> = buf.drain(..=pos).collect();
                let line = String::from_utf8_lossy(&line).trim().to_string();
                let Some(payload) = line.strip_prefix("data:").map(str::trim) else { continue };
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(payload) {
                    if value.get("type").and_then(|item| item.as_str()) == Some("error") {
                        let message = value.pointer("/error/message").and_then(|item| item.as_str()).unwrap_or("Anthropic stream error");
                        emit_status(&app, &req.signal_id, "error", Some(truncate(message, 400)));
                        return Ok(());
                    }
                    if let Some(delta) = value.pointer("/delta/text").and_then(|item| item.as_str()) {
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
            emit_status(&app, &req.signal_id, "error", Some("API key is required for Gemini".into()));
            return Ok(());
        }
        let model = req.provider.model.trim().trim_start_matches("models/");
        let url = format!("{}/models/{}:streamGenerateContent", base.trim_end_matches('/'), model);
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
            emit_status(&app, &req.signal_id, "error", Some(format!("Gemini returned {status}: {text}")));
            return Ok(());
        }
        emit_status(&app, &req.signal_id, "streaming", None);
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(error) => {
                    emit_status(&app, &req.signal_id, "error", Some(format!("stream error: {error}")));
                    return Ok(());
                }
            }
            while let Some(pos) = buf.iter().position(|&byte| byte == b'\n') {
                let line: Vec<u8> = buf.drain(..=pos).collect();
                let line = String::from_utf8_lossy(&line).trim().to_string();
                let Some(payload) = line.strip_prefix("data:").map(str::trim) else { continue };
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(payload) {
                    if let Some(message) = value.pointer("/error/message").and_then(|item| item.as_str()) {
                        emit_status(&app, &req.signal_id, "error", Some(truncate(message, 400)));
                        return Ok(());
                    }
                    if let Some(parts) = value.pointer("/candidates/0/content/parts").and_then(|item| item.as_array()) {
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
            Some(format!("endpoint returned {}: {}", status, truncate(&text, 400))),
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
                emit_status(&app, &req.signal_id, "error", Some(format!("stream error: {e}")));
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
async fn test_provider(provider: AiProviderConfig) -> Result<serde_json::Value, String> {
    if provider.protocol == "offline" || provider.base_url.trim().is_empty() {
        return Err("AI_NOT_CONFIGURED".into());
    }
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
                    .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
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
                            .map(|methods| methods.iter().any(|method| method.as_str() == Some("generateContent")))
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
                .filter_map(|item| item.get("id").and_then(|id| id.as_str()).map(str::to_string))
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
        out.push_str("…");
        out
    }
}

// ---------------- App entry ----------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            list_projects,
            list_project_data,
            load_project,
            save_project,
            delete_project,
            write_text_file,
            read_text_file,
            ai_stream_chat,
            test_provider,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
