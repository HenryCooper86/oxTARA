use crate::files::sync_parent;
use crate::storage::*;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tempfile::NamedTempFile;

const ARCHIVE_SUFFIX: &str = ".trash.json";
const MAX_SAFE_TIMESTAMP: u64 = 9_007_199_254_740_991;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrashedProjectEntry {
    entry_id: String,
    project_id: String,
    name: String,
    deleted_at: u64,
}

#[derive(Serialize)]
pub(crate) struct TrashedProjectList {
    entries: Vec<TrashedProjectEntry>,
    warnings: Vec<String>,
}

fn list_at(trash: &Path) -> Result<TrashedProjectList, String> {
    let _write_guard = storage_write_guard();
    let mut result = TrashedProjectList {
        entries: vec![],
        warnings: vec![],
    };
    let paths = match std::fs::read_dir(trash) {
        Ok(paths) => paths,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(result),
        Err(error) => return Err(format!("cannot list Trash: {error}")),
    };
    for path in paths {
        let path = match path {
            Ok(path) => path,
            Err(error) => {
                result
                    .warnings
                    .push(format!("Could not inspect a Trash entry: {error}"));
                continue;
            }
        };
        let name = path.file_name();
        let Some(name) = name.to_str() else {
            result
                .warnings
                .push("Could not inspect a Trash entry with an invalid filename".into());
            continue;
        };
        let Some(entry_id) = name.strip_suffix(ARCHIVE_SUFFIX) else {
            continue;
        };
        match read_archive(trash, entry_id) {
            Ok(document) => result.entries.push(TrashedProjectEntry {
                entry_id: entry_id.to_string(),
                project_id: document["data"]["id"].as_str().unwrap().to_string(),
                name: document["data"]["name"].as_str().unwrap().to_string(),
                deleted_at: document["deletedAt"].as_u64().unwrap(),
            }),
            Err(error) => result
                .warnings
                .push(format!("Could not load {name}: {error}")),
        }
    }
    result.entries.sort_by(|a, b| {
        b.deleted_at
            .cmp(&a.deleted_at)
            .then_with(|| a.entry_id.cmp(&b.entry_id))
    });
    result.warnings.sort();
    Ok(result)
}

fn validate_entry_id(entry_id: &str) -> Result<(), String> {
    validate_project_id(entry_id).map_err(|error| format!("invalid Trash entry id: {error}"))
}

fn validate_deleted_at(deleted_at: u64) -> Result<(), String> {
    if deleted_at > MAX_SAFE_TIMESTAMP {
        return Err("Trash timestamp must be a nonnegative safe integer in milliseconds".into());
    }
    Ok(())
}

fn archive_path(trash: &Path, entry_id: &str) -> Result<PathBuf, String> {
    validate_entry_id(entry_id)?;
    Ok(trash.join(format!("{entry_id}{ARCHIVE_SUFFIX}")))
}

fn path_present(path: &Path) -> Result<bool, String> {
    match std::fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(format!("cannot inspect {}: {error}", path.display())),
    }
}

/// Like atomic_replace, but neither a previous archive nor an active project
/// may ever be overwritten. persist_noclobber also enforces this at commit time.
fn atomic_create(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("target path has no parent directory")?;
    std::fs::create_dir_all(parent)
        .map_err(|error| format!("cannot create target directory: {error}"))?;
    if let Some(grandparent) = parent.parent() {
        sync_parent(grandparent)?;
    }
    let mut temp = NamedTempFile::new_in(parent)
        .map_err(|error| format!("cannot create temporary file: {error}"))?;
    temp.write_all(bytes)
        .map_err(|error| format!("cannot write temporary file: {error}"))?;
    temp.as_file()
        .sync_all()
        .map_err(|error| format!("cannot sync temporary file: {error}"))?;
    temp.persist_noclobber(path).map_err(|error| {
        format!(
            "cannot create {} without overwriting: {}",
            path.display(),
            error.error
        )
    })?;
    sync_parent(parent)
}

fn remove_if_present(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => sync_parent(path.parent().ok_or("target path has no parent directory")?),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("cannot remove {}: {error}", path.display())),
    }
}

fn archive_from_document(
    document: &serde_json::Value,
    entry_id: &str,
) -> Result<serde_json::Value, String> {
    validate_entry_id(entry_id)?;
    if document
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
        != Some(STORAGE_SCHEMA_VERSION)
    {
        return Err("unsupported or missing Trash schemaVersion".into());
    }
    if document.get("entryId").and_then(serde_json::Value::as_str) != Some(entry_id) {
        return Err("Trash entryId does not match its storage filename".into());
    }
    let deleted_at = document
        .get("deletedAt")
        .and_then(serde_json::Value::as_u64)
        .ok_or("Trash deletedAt must be an integer")?;
    validate_deleted_at(deleted_at)?;
    let data = document
        .get("data")
        .ok_or("Trash entry is missing project data")?;
    validate_project_data(data, None)?;
    Ok(document.clone())
}

fn read_archive(trash: &Path, entry_id: &str) -> Result<serde_json::Value, String> {
    let path = archive_path(trash, entry_id)?;
    let metadata = std::fs::symlink_metadata(&path)
        .map_err(|error| format!("cannot inspect {}: {error}", path.display()))?;
    if !metadata.file_type().is_file() {
        return Err(format!("{} is not a regular Trash archive", path.display()));
    }
    read_validated(&path, &|document| archive_from_document(document, entry_id))
}

fn trash_at(
    projects: &Path,
    trash: &Path,
    id: &str,
    entry_id: &str,
    deleted_at: u64,
) -> Result<(), String> {
    validate_project_id(id)?;
    validate_deleted_at(deleted_at)?;
    let archive = archive_path(trash, entry_id)?;
    let path = projects.join(format!("{id}.tara.json"));
    let backup = backup_file(&path);
    let _write_guard = storage_write_guard();
    if path_present(&archive)? {
        return Err("a Trash archive already exists with this entry id".into());
    }
    check_storage_copies(&path)?;
    let validate = |document: &serde_json::Value| project_data_from_document(document, Some(id));
    // Do not invoke read_with_recovery while holding the storage lock. Reading
    // the valid backup directly also leaves active files unchanged on failure.
    let data = read_validated(&path, &validate).or_else(|primary_error| {
        read_validated(&backup, &validate).map_err(|backup_error| {
            format!(
            "project is unavailable. Primary error: {primary_error}. Backup error: {backup_error}"
        )
        })
    })?;
    let document = serde_json::json!({
        "schemaVersion": STORAGE_SCHEMA_VERSION,
        "entryId": entry_id,
        "deletedAt": deleted_at,
        "data": data,
    });
    let bytes = serde_json::to_vec_pretty(&document).map_err(|error| error.to_string())?;
    atomic_create(&archive, &bytes)?;
    // The durable archive must survive either removal failing, including a
    // partial removal where the backup remains the only active copy.
    remove_if_present(&path)?;
    remove_if_present(&backup)
}

fn restore_at(projects: &Path, trash: &Path, entry_id: &str) -> Result<(), String> {
    validate_entry_id(entry_id)?;
    let _write_guard = storage_write_guard();
    let document = read_archive(trash, entry_id)?;
    let data = &document["data"];
    let id = data["id"].as_str().ok_or("Trash project id is missing")?;
    let path = projects.join(format!("{id}.tara.json"));
    if path_present(&path)? || path_present(&backup_file(&path))? {
        return Err(
            "cannot restore: an active project or recovery backup already has this project id"
                .into(),
        );
    }
    let restored = serde_json::json!({"schemaVersion": STORAGE_SCHEMA_VERSION, "data": data});
    let bytes = serde_json::to_vec_pretty(&restored).map_err(|error| error.to_string())?;
    atomic_create(&path, &bytes)?;
    remove_if_present(&archive_path(trash, entry_id)?)
}

fn purge_at(trash: &Path, entry_id: &str) -> Result<(), String> {
    let path = archive_path(trash, entry_id)?;
    let _write_guard = storage_write_guard();
    remove_if_present(&path)
}

#[tauri::command(async)]
pub(crate) fn trash_project(
    app: AppHandle,
    id: String,
    entry_id: String,
    deleted_at: u64,
) -> Result<(), String> {
    trash_at(
        &projects_dir(&app)?,
        &app_dir(&app)?.join("project-trash"),
        &id,
        &entry_id,
        deleted_at,
    )
}

#[tauri::command(async)]
pub(crate) fn list_trashed_projects(app: AppHandle) -> Result<TrashedProjectList, String> {
    list_at(&app_dir(&app)?.join("project-trash"))
}

#[tauri::command(async)]
pub(crate) fn restore_trashed_project(app: AppHandle, entry_id: String) -> Result<(), String> {
    restore_at(
        &projects_dir(&app)?,
        &app_dir(&app)?.join("project-trash"),
        &entry_id,
    )
}

#[tauri::command(async)]
pub(crate) fn purge_trashed_project(app: AppHandle, entry_id: String) -> Result<(), String> {
    purge_at(&app_dir(&app)?.join("project-trash"), &entry_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::atomic_replace;
    use serde_json::json;
    use tempfile::tempdir;

    fn project() -> serde_json::Value {
        json!({"id":"prj_test", "name":"Full project", "items":[{"id":"item", "custom":[1,2,3]}], "protected":true, "method":"attack-potential", "unknown":{"nested":true}})
    }

    fn archive_document(entry_id: &str, deleted_at: u64) -> serde_json::Value {
        json!({"schemaVersion":1,"entryId":entry_id,"deletedAt":deleted_at,"data":project()})
    }

    fn write_document(path: &Path, data: &serde_json::Value) {
        atomic_replace(path, &serde_json::to_vec(data).unwrap()).unwrap();
    }

    #[test]
    fn trash_archives_full_project_before_removing_active_copies() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        atomic_replace(
            &path,
            &serde_json::to_vec(&json!({"schemaVersion":1,"data":project()})).unwrap(),
        )
        .unwrap();
        atomic_replace(&backup_file(&path), b"old backup").unwrap();
        trash_at(&projects, &trash, "prj_test", "trash_test", 1234).unwrap();
        let envelope: serde_json::Value =
            serde_json::from_slice(&std::fs::read(trash.join("trash_test.trash.json")).unwrap())
                .unwrap();
        assert_eq!(envelope["data"], project());
        assert_eq!(envelope["entryId"], "trash_test");
        assert_eq!(envelope["deletedAt"], 1234);
        assert!(!path.exists());
        assert!(!backup_file(&path).exists());
    }

    #[test]
    fn restore_keeps_all_project_data_and_removes_only_its_archive() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let archive = trash.join("trash_test.trash.json");
        atomic_replace(&archive, &serde_json::to_vec(&json!({"schemaVersion":1,"entryId":"trash_test","deletedAt":1234,"data":project()})).unwrap()).unwrap();
        restore_at(&projects, &trash, "trash_test").unwrap();
        let restored = read_validated(&projects.join("prj_test.tara.json"), &|value| {
            project_data_from_document(value, Some("prj_test"))
        })
        .unwrap();
        assert_eq!(restored, project());
        assert!(!archive.exists());
    }

    #[test]
    fn purge_removes_only_named_archive() {
        let temp = tempdir().unwrap();
        let target = temp.path().join("trash_test.trash.json");
        let other = temp.path().join("trash_other.trash.json");
        atomic_replace(&target, b"even corrupt entries can be purged").unwrap();
        atomic_replace(&other, b"keep this").unwrap();
        purge_at(temp.path(), "trash_test").unwrap();
        assert!(!target.exists());
        assert_eq!(std::fs::read(other).unwrap(), b"keep this");
    }

    #[test]
    fn list_reports_corrupt_and_unsafe_entries_without_hiding_valid_archives() {
        let temp = tempdir().unwrap();
        atomic_replace(&temp.path().join("trash_good.trash.json"), &serde_json::to_vec(&json!({"schemaVersion":1,"entryId":"trash_good","deletedAt":1234,"data":project()})).unwrap()).unwrap();
        atomic_replace(&temp.path().join("trash_broken.trash.json"), b"{broken").unwrap();
        atomic_replace(&temp.path().join("bad.name.trash.json"), b"{}").unwrap();
        let listed = list_at(temp.path()).unwrap();
        assert_eq!(listed.entries.len(), 1);
        assert_eq!(listed.entries[0].entry_id, "trash_good");
        assert_eq!(listed.entries[0].project_id, "prj_test");
        assert_eq!(listed.entries[0].name, "Full project");
        assert_eq!(listed.entries[0].deleted_at, 1234);
        assert_eq!(listed.warnings.len(), 2);
    }

    #[test]
    fn trash_and_restore_round_trip_recovers_valid_backup_when_primary_is_bad_or_missing() {
        for corrupt_primary in [true, false] {
            let temp = tempdir().unwrap();
            let projects = temp.path().join("projects");
            let trash = temp.path().join("trash");
            let path = projects.join("prj_test.tara.json");
            if corrupt_primary {
                atomic_replace(&path, b"invalid primary").unwrap();
            }
            write_document(
                &backup_file(&path),
                &json!({"schemaVersion":1,"meta":{"name":"old metadata"},"data":project()}),
            );
            trash_at(&projects, &trash, "prj_test", "trash_test", 0).unwrap();
            assert!(!path.exists());
            assert!(!backup_file(&path).exists());
            let listed = list_at(&trash).unwrap();
            assert_eq!(listed.entries.len(), 1);
            assert_eq!(listed.entries[0].deleted_at, 0);
            assert!(listed.warnings.is_empty());
            restore_at(&projects, &trash, "trash_test").unwrap();
            let loaded = read_validated(&path, &|document| {
                project_data_from_document(document, Some("prj_test"))
            })
            .unwrap();
            assert_eq!(loaded, project());
            assert!(list_at(&trash).unwrap().entries.is_empty());
        }
    }

    #[test]
    fn archive_collision_preserves_active_primary_backup_and_existing_archive() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        write_document(&path, &project());
        atomic_replace(&backup_file(&path), b"backup bytes").unwrap();
        let archive = trash.join("trash_test.trash.json");
        atomic_replace(&archive, b"existing archive").unwrap();
        let before = std::fs::read(&path).unwrap();
        assert!(trash_at(&projects, &trash, "prj_test", "trash_test", 1234).is_err());
        assert_eq!(std::fs::read(path).unwrap(), before);
        assert_eq!(
            std::fs::read(backup_file(&projects.join("prj_test.tara.json"))).unwrap(),
            b"backup bytes"
        );
        assert_eq!(std::fs::read(archive).unwrap(), b"existing archive");
    }

    #[test]
    fn archive_write_failure_leaves_corrupt_primary_and_valid_backup_unchanged() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        atomic_replace(&path, b"damaged primary").unwrap();
        write_document(&backup_file(&path), &project());
        let backup_before = std::fs::read(backup_file(&path)).unwrap();
        atomic_replace(&trash, b"cannot create archives under a file").unwrap();
        assert!(trash_at(&projects, &trash, "prj_test", "trash_test", 1234).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"damaged primary");
        assert_eq!(std::fs::read(backup_file(&path)).unwrap(), backup_before);
    }

    #[test]
    fn failed_backup_removal_keeps_durable_archive_after_primary_was_removed() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        write_document(&path, &project());
        std::fs::create_dir(backup_file(&path)).unwrap();
        assert!(trash_at(&projects, &trash, "prj_test", "trash_test", 1234).is_err());
        assert!(!path.exists());
        assert!(backup_file(&path).is_dir());
        assert_eq!(
            read_archive(&trash, "trash_test").unwrap()["data"],
            project()
        );
        assert!(restore_at(&projects, &trash, "trash_test").is_err());
    }

    #[test]
    fn failed_primary_removal_keeps_archive_and_valid_backup() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        std::fs::create_dir_all(&path).unwrap();
        write_document(&backup_file(&path), &project());
        assert!(trash_at(&projects, &trash, "prj_test", "trash_test", 1234).is_err());
        assert!(path.is_dir());
        assert!(backup_file(&path).is_file());
        assert_eq!(
            read_archive(&trash, "trash_test").unwrap()["data"],
            project()
        );
    }

    #[test]
    fn restore_refuses_existing_primary_or_backup_without_overwriting_either() {
        for backup_collision in [true, false] {
            let temp = tempdir().unwrap();
            let projects = temp.path().join("projects");
            let trash = temp.path().join("trash");
            let path = projects.join("prj_test.tara.json");
            let collision = if backup_collision {
                backup_file(&path)
            } else {
                path.clone()
            };
            atomic_replace(&collision, b"must remain unchanged even if invalid JSON").unwrap();
            let archive = trash.join("trash_test.trash.json");
            write_document(&archive, &archive_document("trash_test", 1234));
            let before = std::fs::read(&archive).unwrap();
            assert!(restore_at(&projects, &trash, "trash_test").is_err());
            assert_eq!(
                std::fs::read(collision).unwrap(),
                b"must remain unchanged even if invalid JSON"
            );
            assert_eq!(std::fs::read(archive).unwrap(), before);
            if backup_collision {
                assert!(!path.exists());
            }
        }
    }

    #[test]
    fn restore_write_failure_preserves_archive() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        atomic_replace(&projects, b"not a directory").unwrap();
        let archive = trash.join("trash_test.trash.json");
        write_document(&archive, &archive_document("trash_test", 1234));
        let before = std::fs::read(&archive).unwrap();
        assert!(restore_at(&projects, &trash, "trash_test").is_err());
        assert_eq!(std::fs::read(archive).unwrap(), before);
        assert_eq!(std::fs::read(projects).unwrap(), b"not a directory");
    }

    #[test]
    fn trash_refuses_unrecoverable_or_mismatched_project_without_removing_data() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        let mut mismatched = project();
        mismatched["id"] = json!("prj_other");
        write_document(&path, &mismatched);
        atomic_replace(&backup_file(&path), b"corrupt backup").unwrap();
        let primary_before = std::fs::read(&path).unwrap();
        assert!(trash_at(&projects, &trash, "prj_test", "trash_test", 1234).is_err());
        assert_eq!(std::fs::read(path).unwrap(), primary_before);
        assert_eq!(
            std::fs::read(backup_file(&projects.join("prj_test.tara.json"))).unwrap(),
            b"corrupt backup"
        );
        assert!(list_at(&trash).unwrap().entries.is_empty());
    }

    #[test]
    fn invalid_ids_and_timestamps_cannot_remove_active_or_unrelated_files() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let path = projects.join("prj_test.tara.json");
        write_document(&path, &project());
        let outside = temp.path().join("outside.trash.json");
        atomic_replace(&outside, b"outside data").unwrap();
        for invalid in [
            "",
            ".",
            "..",
            "../outside",
            "/outside",
            "dir/entry",
            "dir\\entry",
            "bad.name",
            "中文",
            &"x".repeat(129),
        ] {
            assert!(trash_at(&projects, &trash, invalid, "trash_test", 1234).is_err());
            assert!(trash_at(&projects, &trash, "prj_test", invalid, 1234).is_err());
            assert!(restore_at(&projects, &trash, invalid).is_err());
            assert!(purge_at(&trash, invalid).is_err());
        }
        for invalid in [MAX_SAFE_TIMESTAMP + 1, u64::MAX] {
            assert!(trash_at(&projects, &trash, "prj_test", "trash_test", invalid).is_err());
        }
        assert_eq!(std::fs::read(outside).unwrap(), b"outside data");
        assert_eq!(
            read_validated(&path, &|value| project_data_from_document(
                value,
                Some("prj_test")
            ))
            .unwrap(),
            project()
        );
        assert!(list_at(&trash).unwrap().entries.is_empty());
    }

    #[test]
    fn invalid_archive_schema_and_project_data_are_reported_and_never_restored() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        let valid = archive_document("trash_test", 1234);
        let mut invalid_documents = vec![json!(null), json!({})];
        for (field, value) in [
            ("schemaVersion", json!(2)),
            ("schemaVersion", json!(null)),
            ("entryId", json!("trash_other")),
            ("entryId", json!("../escape")),
            ("deletedAt", json!(-1)),
            ("deletedAt", json!(1.5)),
            ("deletedAt", json!(MAX_SAFE_TIMESTAMP + 1)),
            ("data", json!(null)),
        ] {
            let mut document = valid.clone();
            document[field] = value;
            invalid_documents.push(document);
        }
        for (field, value) in [
            ("id", json!("../escape")),
            ("name", json!(4)),
            ("items", json!({})),
        ] {
            let mut document = valid.clone();
            document["data"][field] = value;
            invalid_documents.push(document);
        }
        let archive = trash.join("trash_test.trash.json");
        for document in invalid_documents {
            write_document(&archive, &document);
            let before = std::fs::read(&archive).unwrap();
            assert!(
                restore_at(&projects, &trash, "trash_test").is_err(),
                "{document}"
            );
            let listed = list_at(&trash).unwrap();
            assert!(listed.entries.is_empty());
            assert_eq!(listed.warnings.len(), 1);
            assert_eq!(std::fs::read(&archive).unwrap(), before);
            assert!(!projects.exists());
        }
    }

    #[test]
    fn list_is_empty_before_first_deletion_and_orders_by_newest_first() {
        let temp = tempdir().unwrap();
        let trash = temp.path().join("trash");
        let empty = list_at(&trash).unwrap();
        assert!(empty.entries.is_empty());
        assert!(empty.warnings.is_empty());
        for (id, time) in [
            ("trash_old", 1),
            ("trash_new", 3000),
            ("trash_middle", 2000),
        ] {
            write_document(
                &trash.join(format!("{id}.trash.json")),
                &archive_document(id, time),
            );
        }
        let listed = list_at(&trash).unwrap();
        assert_eq!(
            listed
                .entries
                .iter()
                .map(|entry| entry.entry_id.as_str())
                .collect::<Vec<_>>(),
            vec!["trash_new", "trash_middle", "trash_old"]
        );
        let serialized = serde_json::to_value(listed).unwrap();
        assert_eq!(
            serialized["entries"][0],
            json!({"entryId":"trash_new","projectId":"prj_test","name":"Full project","deletedAt":3000})
        );
    }

    #[cfg(unix)]
    #[test]
    fn archive_symlinks_are_reported_and_purging_never_follows_the_link() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        std::fs::create_dir(&trash).unwrap();
        let outside = temp.path().join("outside.json");
        write_document(&outside, &archive_document("trash_test", 1234));
        let before = std::fs::read(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, trash.join("trash_test.trash.json")).unwrap();
        let listed = list_at(&trash).unwrap();
        assert!(listed.entries.is_empty());
        assert_eq!(listed.warnings.len(), 1);
        assert!(restore_at(&projects, &trash, "trash_test").is_err());
        purge_at(&trash, "trash_test").unwrap();
        assert_eq!(std::fs::read(outside).unwrap(), before);
        assert!(!projects.exists());
    }

    #[cfg(unix)]
    #[test]
    fn restore_refuses_dangling_active_symlinks() {
        let temp = tempdir().unwrap();
        let projects = temp.path().join("projects");
        let trash = temp.path().join("trash");
        std::fs::create_dir(&projects).unwrap();
        let path = projects.join("prj_test.tara.json");
        std::os::unix::fs::symlink(temp.path().join("missing"), &path).unwrap();
        write_document(
            &trash.join("trash_test.trash.json"),
            &archive_document("trash_test", 1234),
        );
        assert!(restore_at(&projects, &trash, "trash_test").is_err());
        assert!(std::fs::symlink_metadata(&path)
            .unwrap()
            .file_type()
            .is_symlink());
        assert!(read_archive(&trash, "trash_test").is_ok());
    }
}
