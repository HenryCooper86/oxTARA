use crate::secrets::{resolve_provider_api_key, OsSecretStore};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::watch;

const DEFAULT_SYSTEM_PROMPT: &str = "You are oxTARA, an expert automotive cybersecurity analyst specialising in ISO/SAE 21434 Threat Analysis and Risk Assessment. Answer precisely, using automotive domain terminology (ECU, CAN, Ethernet, OTA, HSM, secure boot, etc.). When asked for structured data, reply with valid JSON only.";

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
    status: String, // connecting | streaming | done | cancelled | error
    message: Option<String>,
}

#[derive(Clone, Default)]
pub(crate) struct ActiveAiStreams {
    tokens: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

struct StreamRegistration {
    tokens: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
    signal_id: String,
}

impl Drop for StreamRegistration {
    fn drop(&mut self) {
        let mut guard = self.tokens.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(&self.signal_id);
    }
}

impl ActiveAiStreams {
    fn register(&self, signal_id: &str) -> (watch::Receiver<bool>, StreamRegistration) {
        let (tx, rx) = watch::channel(false);
        {
            let mut guard = self.tokens.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(previous) = guard.insert(signal_id.to_string(), tx) {
                let _ = previous.send(true);
            }
        }
        (
            rx,
            StreamRegistration {
                tokens: Arc::clone(&self.tokens),
                signal_id: signal_id.to_string(),
            },
        )
    }

    pub(crate) fn cancel(&self, signal_id: &str) -> bool {
        let guard = self.tokens.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(tx) = guard.get(signal_id) {
            let _ = tx.send(true);
            true
        } else {
            false
        }
    }
}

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
    } else if b.ends_with("/v1") {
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

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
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

async fn wait_cancelled(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    while rx.changed().await.is_ok() {
        if *rx.borrow() {
            return;
        }
    }
    // Sender dropped without cancellation: keep waiting forever so select! picks the work branch.
    std::future::pending::<()>().await;
}

async fn send_cancellable(
    request: reqwest::RequestBuilder,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<Result<reqwest::Response, reqwest::Error>, ()> {
    tokio::select! {
        biased;
        _ = wait_cancelled(cancel_rx) => Err(()),
        result = request.send() => Ok(result),
    }
}

#[tauri::command]
pub(crate) fn ai_cancel_stream(streams: State<'_, ActiveAiStreams>, signal_id: String) -> bool {
    streams.cancel(&signal_id)
}

#[tauri::command]
pub(crate) async fn ai_stream_chat(
    app: AppHandle,
    streams: State<'_, ActiveAiStreams>,
    mut req: AiRequest,
) -> Result<(), String> {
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

    let (mut cancel_rx, _guard) = streams.register(&req.signal_id);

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
        let resp = match send_cancellable(client.post(&url).json(&body), &mut cancel_rx).await {
            Err(()) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "cancelled",
                    Some("Generation cancelled.".into()),
                );
                return Ok(());
            }
            Ok(Ok(r)) => r,
            Ok(Err(e)) => {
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
        loop {
            let next = tokio::select! {
                biased;
                _ = wait_cancelled(&mut cancel_rx) => {
                    emit_status(&app, &req.signal_id, "cancelled", Some("Generation cancelled.".into()));
                    return Ok(());
                }
                item = stream.next() => item,
            };
            let Some(chunk) = next else { break };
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
        let request = client
            .post(&url)
            .header("x-api-key", req.provider.api_key.trim())
            .header("anthropic-version", "2023-06-01")
            .json(&body);
        let resp = match send_cancellable(request, &mut cancel_rx).await {
            Err(()) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "cancelled",
                    Some("Generation cancelled.".into()),
                );
                return Ok(());
            }
            Ok(Ok(response)) => response,
            Ok(Err(error)) => {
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
        loop {
            let next = tokio::select! {
                biased;
                _ = wait_cancelled(&mut cancel_rx) => {
                    emit_status(&app, &req.signal_id, "cancelled", Some("Generation cancelled.".into()));
                    return Ok(());
                }
                item = stream.next() => item,
            };
            let Some(chunk) = next else { break };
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
        let request = client
            .post(&url)
            .query(&[("alt", "sse"), ("key", req.provider.api_key.trim())])
            .json(&body);
        let resp = match send_cancellable(request, &mut cancel_rx).await {
            Err(()) => {
                emit_status(
                    &app,
                    &req.signal_id,
                    "cancelled",
                    Some("Generation cancelled.".into()),
                );
                return Ok(());
            }
            Ok(Ok(response)) => response,
            Ok(Err(error)) => {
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
        loop {
            let next = tokio::select! {
                biased;
                _ = wait_cancelled(&mut cancel_rx) => {
                    emit_status(&app, &req.signal_id, "cancelled", Some("Generation cancelled.".into()));
                    return Ok(());
                }
                item = stream.next() => item,
            };
            let Some(chunk) = next else { break };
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
    let resp = match send_cancellable(builder, &mut cancel_rx).await {
        Err(()) => {
            emit_status(
                &app,
                &req.signal_id,
                "cancelled",
                Some("Generation cancelled.".into()),
            );
            return Ok(());
        }
        Ok(Ok(r)) => r,
        Ok(Err(e)) => {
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
    loop {
        let next = tokio::select! {
            biased;
            _ = wait_cancelled(&mut cancel_rx) => {
                emit_status(&app, &req.signal_id, "cancelled", Some("Generation cancelled.".into()));
                return Ok(());
            }
            item = stream.next() => item,
        };
        let Some(chunk) = next else { break };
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
pub(crate) async fn test_provider(
    mut provider: AiProviderConfig,
) -> Result<serde_json::Value, String> {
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
                    .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(str::to_string))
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

#[cfg(test)]
mod tests {
    use super::*;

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

    #[tokio::test]
    async fn active_streams_cancel_wakes_waiter_and_cleans_up_on_drop() {
        let streams = ActiveAiStreams::default();
        assert!(!streams.cancel("missing"));

        let (mut rx, guard) = streams.register("sig-1");
        assert!(!*rx.borrow());
        assert!(streams.cancel("sig-1"));
        wait_cancelled(&mut rx).await;
        assert!(*rx.borrow());

        drop(guard);
        assert!(!streams.cancel("sig-1"));
    }
}
