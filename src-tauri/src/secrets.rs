#[cfg(not(feature = "desktop-tests"))]
use keyring::{Entry, Error as KeyringError};
use serde_json::Value;
use std::collections::BTreeSet;

#[cfg(not(feature = "desktop-tests"))]
const KEYRING_SERVICE: &str = "com.oxtara.taraagent.ai-provider";

pub trait SecretStore {
    fn set(&self, provider_id: &str, secret: &str) -> Result<(), String>;
    fn get(&self, provider_id: &str) -> Result<String, String>;
    fn delete(&self, provider_id: &str) -> Result<(), String>;
}

pub struct OsSecretStore;

#[cfg(not(feature = "desktop-tests"))]
fn keyring_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, provider_id).map_err(|error| {
        format!("cannot access the OS credential store for provider {provider_id:?}: {error}")
    })
}

#[cfg(not(feature = "desktop-tests"))]
impl SecretStore for OsSecretStore {
    fn set(&self, provider_id: &str, secret: &str) -> Result<(), String> {
        keyring_entry(provider_id)?
            .set_password(secret)
            .map_err(|error| {
                format!("cannot store the credential for provider {provider_id:?}: {error}")
            })
    }

    fn get(&self, provider_id: &str) -> Result<String, String> {
        keyring_entry(provider_id)?
            .get_password()
            .map_err(|error| match error {
                KeyringError::NoEntry => {
                    format!("the saved credential for provider {provider_id:?} is unavailable")
                }
                other => {
                    format!("cannot read the credential for provider {provider_id:?}: {other}")
                }
            })
    }

    fn delete(&self, provider_id: &str) -> Result<(), String> {
        match keyring_entry(provider_id)?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(error) => Err(format!(
                "cannot remove the credential for provider {provider_id:?}: {error}"
            )),
        }
    }
}

// Desktop storage tests run offline. Even accidental provider configuration
// must never read, replace or delete credentials belonging to the installed app.
#[cfg(feature = "desktop-tests")]
impl SecretStore for OsSecretStore {
    fn set(&self, _provider_id: &str, _secret: &str) -> Result<(), String> {
        Err("Credential storage is disabled in desktop test builds".into())
    }

    fn get(&self, _provider_id: &str) -> Result<String, String> {
        Err("Credential storage is disabled in desktop test builds".into())
    }

    fn delete(&self, _provider_id: &str) -> Result<(), String> {
        Ok(())
    }
}

pub struct PreparedSettings {
    pub data: Value,
    pub delete_after_commit: BTreeSet<String>,
}

fn legacy_provider_id(data: &Value) -> Option<String> {
    data.get("provider")
        .and_then(Value::as_str)
        .filter(|provider| !provider.is_empty() && *provider != "offline")
        .map(|provider| format!("legacy:{provider}"))
}

fn secret_ids(data: &Value) -> BTreeSet<String> {
    let mut ids = BTreeSet::new();
    if let Some(providers) = data.get("providers").and_then(Value::as_array) {
        for provider in providers {
            let Some(object) = provider.as_object() else {
                continue;
            };
            if object.get("protocol").and_then(Value::as_str) == Some("offline") {
                continue;
            }
            let has_inline = object
                .get("apiKey")
                .and_then(Value::as_str)
                .is_some_and(|secret| !secret.trim().is_empty());
            let stored = object
                .get("credentialStored")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if has_inline || stored {
                if let Some(id) = object.get("id").and_then(Value::as_str) {
                    ids.insert(id.to_string());
                }
            }
        }
    }

    let has_legacy_inline = data
        .get("apiKey")
        .and_then(Value::as_str)
        .is_some_and(|secret| !secret.trim().is_empty());
    let legacy_stored = data
        .get("credentialStored")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if has_legacy_inline || legacy_stored {
        if let Some(id) = legacy_provider_id(data) {
            ids.insert(id);
        }
    }
    ids
}

pub fn contains_plaintext_secret(data: &Value) -> bool {
    let provider_secret = data
        .get("providers")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .any(|provider| {
            provider
                .get("apiKey")
                .and_then(Value::as_str)
                .is_some_and(|secret| !secret.trim().is_empty())
        });
    provider_secret
        || data
            .get("apiKey")
            .and_then(Value::as_str)
            .is_some_and(|secret| !secret.trim().is_empty())
}

pub fn prepare_settings_for_storage(
    settings: &Value,
    previous: Option<&Value>,
    store: &impl SecretStore,
) -> Result<PreparedSettings, String> {
    let mut data = settings.clone();
    let legacy_id = legacy_provider_id(&data);
    let object = data
        .as_object_mut()
        .ok_or_else(|| "settings data must be a JSON object".to_string())?;
    let previous_ids = previous.map(secret_ids).unwrap_or_default();
    let mut retained_ids = BTreeSet::new();
    let mut delete_after_commit = BTreeSet::new();

    if let Some(providers) = object.get_mut("providers").and_then(Value::as_array_mut) {
        for provider in providers {
            let provider = provider
                .as_object_mut()
                .ok_or_else(|| "settings providers must be JSON objects".to_string())?;
            let id = provider
                .get("id")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
                .ok_or_else(|| "settings provider is missing a valid id".to_string())?
                .to_string();
            let offline = provider.get("protocol").and_then(Value::as_str) == Some("offline");
            let inline_secret = provider
                .get("apiKey")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_string();
            let already_stored = provider
                .get("credentialStored")
                .and_then(Value::as_bool)
                .unwrap_or(false);

            let stored = if offline {
                false
            } else if !inline_secret.is_empty() {
                store.set(&id, &inline_secret)?;
                true
            } else {
                already_stored
            };

            provider.insert("apiKey".into(), Value::String(String::new()));
            provider.insert("credentialStored".into(), Value::Bool(stored));
            if stored {
                retained_ids.insert(id);
            } else if !offline {
                delete_after_commit.insert(id);
            }
        }
    }

    if let Some(id) = legacy_id {
        let inline_secret = object
            .get("apiKey")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_string();
        let already_stored = object
            .get("credentialStored")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let stored = if !inline_secret.is_empty() {
            store.set(&id, &inline_secret)?;
            true
        } else {
            already_stored
        };
        object.insert("apiKey".into(), Value::String(String::new()));
        object.insert("credentialStored".into(), Value::Bool(stored));
        if stored {
            retained_ids.insert(id);
        } else {
            delete_after_commit.insert(id);
        }
    }

    delete_after_commit.extend(previous_ids.difference(&retained_ids).cloned());
    Ok(PreparedSettings {
        data,
        delete_after_commit,
    })
}

pub fn commit_secret_deletions(
    provider_ids: &BTreeSet<String>,
    store: &impl SecretStore,
) -> Result<(), String> {
    for provider_id in provider_ids {
        store.delete(provider_id)?;
    }
    Ok(())
}

pub fn resolve_provider_api_key(
    provider_id: &str,
    inline_secret: &str,
    credential_stored: bool,
    store: &impl SecretStore,
) -> Result<String, String> {
    if !inline_secret.trim().is_empty() {
        return Ok(inline_secret.trim().to_string());
    }
    if credential_stored {
        return store.get(provider_id);
    }
    Ok(String::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;
    use std::collections::BTreeMap;

    #[cfg(feature = "desktop-tests")]
    #[test]
    fn desktop_build_never_accesses_os_credentials() {
        let store = OsSecretStore;
        assert!(store
            .set("test-provider", "synthetic")
            .unwrap_err()
            .contains("disabled"));
        assert!(store.get("test-provider").unwrap_err().contains("disabled"));
        assert!(store.delete("test-provider").is_ok());
    }

    #[derive(Default)]
    struct MemorySecretStore {
        secrets: RefCell<BTreeMap<String, String>>,
    }

    impl SecretStore for MemorySecretStore {
        fn set(&self, provider_id: &str, secret: &str) -> Result<(), String> {
            self.secrets
                .borrow_mut()
                .insert(provider_id.to_string(), secret.to_string());
            Ok(())
        }

        fn get(&self, provider_id: &str) -> Result<String, String> {
            self.secrets
                .borrow()
                .get(provider_id)
                .cloned()
                .ok_or_else(|| "missing".to_string())
        }

        fn delete(&self, provider_id: &str) -> Result<(), String> {
            self.secrets.borrow_mut().remove(provider_id);
            Ok(())
        }
    }

    fn provider(id: &str, key: &str, stored: bool) -> Value {
        json!({
            "id": id,
            "protocol": "openai-compatible",
            "apiKey": key,
            "credentialStored": stored
        })
    }

    #[test]
    fn inline_provider_keys_move_to_the_secret_store_and_leave_no_plaintext() {
        let store = MemorySecretStore::default();
        let input = json!({ "providers": [provider("cloud-1", "top-secret", false)] });
        let prepared = prepare_settings_for_storage(&input, None, &store).unwrap();

        assert_eq!(store.get("cloud-1").unwrap(), "top-secret");
        assert_eq!(prepared.data["providers"][0]["apiKey"], "");
        assert_eq!(prepared.data["providers"][0]["credentialStored"], true);
        assert!(!contains_plaintext_secret(&prepared.data));
        assert!(!serde_json::to_string(&prepared.data)
            .unwrap()
            .contains("top-secret"));
    }

    #[test]
    fn existing_stored_markers_preserve_credentials_without_rewriting_them() {
        let store = MemorySecretStore::default();
        store.set("cloud-1", "existing-secret").unwrap();
        let input = json!({ "providers": [provider("cloud-1", "", true)] });
        let prepared = prepare_settings_for_storage(&input, None, &store).unwrap();

        assert_eq!(store.get("cloud-1").unwrap(), "existing-secret");
        assert!(prepared.delete_after_commit.is_empty());
    }

    #[test]
    fn cleared_and_removed_credentials_are_deleted_only_after_commit() {
        let store = MemorySecretStore::default();
        store.set("clear-me", "one").unwrap();
        store.set("remove-me", "two").unwrap();
        let previous = json!({
            "providers": [provider("clear-me", "", true), provider("remove-me", "", true)]
        });
        let next = json!({ "providers": [provider("clear-me", "", false)] });
        let prepared = prepare_settings_for_storage(&next, Some(&previous), &store).unwrap();

        assert_eq!(store.get("clear-me").unwrap(), "one");
        assert_eq!(store.get("remove-me").unwrap(), "two");
        assert_eq!(
            prepared.delete_after_commit,
            BTreeSet::from(["clear-me".to_string(), "remove-me".to_string()])
        );
        commit_secret_deletions(&prepared.delete_after_commit, &store).unwrap();
        assert!(store.get("clear-me").is_err());
        assert!(store.get("remove-me").is_err());
    }

    #[test]
    fn legacy_single_provider_keys_use_a_deterministic_identity() {
        let store = MemorySecretStore::default();
        let input = json!({
            "provider": "openai",
            "apiKey": "legacy-secret",
            "credentialStored": false
        });
        let prepared = prepare_settings_for_storage(&input, None, &store).unwrap();

        assert_eq!(store.get("legacy:openai").unwrap(), "legacy-secret");
        assert_eq!(prepared.data["apiKey"], "");
        assert_eq!(prepared.data["credentialStored"], true);
    }

    #[test]
    fn runtime_resolution_prefers_staged_keys_then_uses_the_secret_store() {
        let store = MemorySecretStore::default();
        store.set("cloud-1", "stored-secret").unwrap();

        assert_eq!(
            resolve_provider_api_key("cloud-1", "staged-secret", true, &store).unwrap(),
            "staged-secret"
        );
        assert_eq!(
            resolve_provider_api_key("cloud-1", "", true, &store).unwrap(),
            "stored-secret"
        );
        assert_eq!(
            resolve_provider_api_key("cloud-1", "", false, &store).unwrap(),
            ""
        );
    }
}
