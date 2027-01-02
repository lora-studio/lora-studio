use crate::backend::BackendManager;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};

pub const STORAGE_CONFIG_FILENAME: &str = "storage-config.json";
pub const DATA_DIR_MIGRATION_PROGRESS_EVENT: &str = "data-dir-migration-progress";
const MIGRATION_HEADROOM_BYTES: u64 = 512 * 1024 * 1024;
const COPY_BUF_SIZE: usize = 256 * 1024;
const PROGRESS_EMIT_STEP_BYTES: u64 = 4 * 1024 * 1024;

pub const PORTABLE_ENTRIES: &[&str] = &[
    "projects",
    "system/lora_studio.db",
    "system/lora_studio.db-wal",
    "system/lora_studio.db-shm",
    "system/catalog",
];

pub const MANAGED_CLEANUP_ENTRIES: &[&str] = &["projects", "system"];

fn join_rel_entry(base: &Path, rel: &str) -> PathBuf {
    rel.split('/').fold(base.to_path_buf(), |acc, seg| {
        if seg.is_empty() { acc } else { acc.join(seg) }
    })
}

#[derive(Clone, Default)]
pub struct StorageMigrationGuard {
    active: Arc<AtomicBool>,
}

struct GuardReset(Arc<AtomicBool>);

impl Drop for GuardReset {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl StorageMigrationGuard {
    fn try_acquire(&self) -> Result<GuardReset, String> {
        if self
            .active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err("A data directory migration is already in progress.".to_string());
        }
        Ok(GuardReset(self.active.clone()))
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBootstrapConfig {
    pub data_dir: Option<String>,
    pub previous_data_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirInfo {
    pub current_dir: String,
    pub default_dir: String,
    pub is_custom: bool,
    pub env_override: bool,
    pub is_dev_mode: bool,
    pub previous_data_dir: Option<String>,
    pub previous_data_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirMigrationProgress {
    pub phase: String,
    pub message: String,
    pub copied_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirMigrationResult {
    pub new_data_dir: String,
    pub previous_data_dir: Option<String>,
    pub previous_data_size_bytes: u64,
    pub mode: String,
    pub requires_manual_dev_restart: bool,
}

fn config_dir_for_app(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| std::env::temp_dir().join("lora-studio"))
}

fn default_data_dir_for_app(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("lora-studio"))
}

fn env_data_dir_override() -> Option<PathBuf> {
    std::env::var("LORA_STUDIO_DATA_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

fn load_storage_config_from_dir(config_dir: &Path) -> StorageBootstrapConfig {
    let path = config_dir.join(STORAGE_CONFIG_FILENAME);
    let Ok(raw) = fs::read_to_string(path) else {
        return StorageBootstrapConfig::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_storage_config_to_dir(
    config_dir: &Path,
    cfg: &StorageBootstrapConfig,
) -> Result<(), String> {
    fs::create_dir_all(config_dir)
        .map_err(|err| format!("Failed to create config directory: {err}"))?;
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|err| format!("Failed to serialize storage config: {err}"))?;
    let target = config_dir.join(STORAGE_CONFIG_FILENAME);
    let tmp = config_dir.join(format!("{STORAGE_CONFIG_FILENAME}.tmp"));

    fs::write(&tmp, json.as_bytes())
        .map_err(|err| format!("Failed to write temp storage config: {err}"))?;
    if fs::rename(&tmp, &target).is_err() {
        fs::write(&target, json.as_bytes())
            .map_err(|err| format!("Failed to save storage config: {err}"))?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

pub fn resolve_effective_data_dir(app: &AppHandle) -> PathBuf {
    if let Some(env_dir) = env_data_dir_override() {
        return env_dir;
    }
    let config_dir = config_dir_for_app(app);
    let cfg = load_storage_config_from_dir(&config_dir);
    if let Some(custom) = cfg
        .data_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return PathBuf::from(custom);
    }
    default_data_dir_for_app(app)
}

fn normalized_components(path: &Path) -> Vec<String> {
    path.components()
        .filter(|c| !matches!(c, Component::CurDir))
        .map(|c| {
            let s = c.as_os_str().to_string_lossy().to_string();
            if cfg!(target_os = "windows") {
                s.to_lowercase()
            } else {
                s
            }
        })
        .collect()
}

fn paths_equal(a: &Path, b: &Path) -> bool {
    normalized_components(a) == normalized_components(b)
}

fn is_path_prefix(prefix: &Path, candidate: &Path) -> bool {
    let p_parts = normalized_components(prefix);
    let c_parts = normalized_components(candidate);
    c_parts.len() >= p_parts.len() && c_parts[..p_parts.len()] == p_parts[..]
}

fn has_ntfs_ads_colon(path: &Path) -> bool {
    if !cfg!(target_os = "windows") {
        return false;
    }
    for comp in path.components() {
        match comp {
            Component::Prefix(prefix) => match prefix.kind() {
                Prefix::Disk(_) | Prefix::VerbatimDisk(_) => continue,
                _ => continue,
            },
            _ => {
                if comp.as_os_str().to_string_lossy().contains(':') {
                    return true;
                }
            }
        }
    }
    false
}

fn has_invalid_windows_segment(name: &str) -> bool {
    if name.ends_with(' ') || name.ends_with('.') {
        return true;
    }
    if name
        .chars()
        .any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*') || (c as u32) < 0x20)
    {
        return true;
    }
    let stem = name.split('.').next().unwrap_or(name).trim();
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn validate_windows_path_segments(path: &Path) -> Result<(), String> {
    for comp in path.components() {
        if let Component::Normal(os) = comp {
            let name = os.to_string_lossy();
            if has_invalid_windows_segment(&name) {
                return Err(format!(
                    "Target directory path contains an invalid or reserved Windows name: '{name}'."
                ));
            }
        }
    }
    Ok(())
}

pub fn validate_target_data_dir(
    current: &Path,
    raw_target: &str,
    mode: &str,
) -> Result<PathBuf, String> {
    let trimmed = raw_target.trim();
    if trimmed.is_empty() {
        return Err("Target directory path cannot be empty.".to_string());
    }
    if mode != "move" && mode != "switch" {
        return Err(format!("Unsupported migration mode: {mode}"));
    }

    let target = PathBuf::from(trimmed);
    if !target.is_absolute() {
        return Err("Target directory must be an absolute path.".to_string());
    }
    if target
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err("Target directory cannot contain parent traversal ('..').".to_string());
    }
    if has_ntfs_ads_colon(&target) {
        return Err("Target directory path contains an invalid ':' character.".to_string());
    }
    if cfg!(target_os = "windows") {
        validate_windows_path_segments(&target)?;
    }
    if target.parent().is_none() {
        return Err(
            "Cannot use a drive or filesystem root directly. Choose a subfolder instead."
                .to_string(),
        );
    }
    if paths_equal(current, &target) {
        return Err("Target directory is already the active Data Directory.".to_string());
    }
    if is_path_prefix(current, &target) {
        return Err("Target directory cannot be inside the current Data Directory.".to_string());
    }
    if is_path_prefix(&target, current) {
        return Err("Target directory cannot contain the current Data Directory.".to_string());
    }
    if target.exists() && !target.is_dir() {
        return Err("Target path exists and is not a directory.".to_string());
    }
    if mode == "move" && target.join("system").join("lora_studio.db").exists() {
        return Err(
            "Target folder already contains a LoRA Studio database. Choose an empty folder or use 'Switch without copying'."
                .to_string(),
        );
    }

    Ok(target)
}

fn dir_size_no_symlinks(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.file_type().is_symlink() {
        return 0;
    }
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            total = total.saturating_add(dir_size_no_symlinks(&entry.path()));
        }
    }
    total
}

fn sum_entries_size(base: &Path, entries: &[&str]) -> u64 {
    entries
        .iter()
        .map(|name| dir_size_no_symlinks(&join_rel_entry(base, name)))
        .fold(0u64, u64::saturating_add)
}

#[cfg(target_os = "windows")]
fn available_disk_bytes(path: &Path) -> Option<u64> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            lp_directory_name: *const u16,
            lp_free_bytes_available_to_caller: *mut u64,
            lp_total_number_of_bytes: *mut u64,
            lp_total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }

    let mut ancestor = path;
    while !ancestor.exists() {
        let Some(parent) = ancestor.parent() else {
            break;
        };
        ancestor = parent;
    }

    let wide: Vec<u16> = ancestor
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut free_available: u64 = 0;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &raw mut free_available,
            std::ptr::null_mut::<u64>().cast::<u64>(),
            std::ptr::null_mut::<c_void>().cast::<u64>(),
        )
    };
    if ok != 0 { Some(free_available) } else { None }
}

#[cfg(unix)]
fn available_disk_bytes(path: &Path) -> Option<u64> {
    let mut ancestor = path;
    while !ancestor.exists() {
        let Some(parent) = ancestor.parent() else {
            break;
        };
        ancestor = parent;
    }
    let output = std::process::Command::new("df")
        .arg("-Pk")
        .arg(ancestor)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let data_line = stdout.lines().nth(1)?;
    let avail_kb = data_line.split_whitespace().nth(3)?.parse::<u64>().ok()?;
    Some(avail_kb.saturating_mul(1024))
}

fn emit_progress(
    app: &AppHandle,
    phase: &str,
    message: impl Into<String>,
    copied_bytes: u64,
    total_bytes: u64,
    percent: u8,
) {
    let _ = app.emit(
        DATA_DIR_MIGRATION_PROGRESS_EVENT,
        DataDirMigrationProgress {
            phase: phase.to_string(),
            message: message.into(),
            copied_bytes,
            total_bytes,
            percent,
        },
    );
}

fn copy_file_with_progress(
    src: &Path,
    dst: &Path,
    copied_bytes: &mut u64,
    last_emitted: &mut u64,
    total_bytes: u64,
    on_progress: &mut impl FnMut(u64, u64),
) -> Result<(), String> {
    let mut reader =
        File::open(src).map_err(|err| format!("Failed to open {}: {err}", src.display()))?;
    let mut writer =
        File::create(dst).map_err(|err| format!("Failed to create {}: {err}", dst.display()))?;
    let mut buf = vec![0u8; COPY_BUF_SIZE];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|err| format!("Failed to read {}: {err}", src.display()))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|err| format!("Failed to write {}: {err}", dst.display()))?;
        *copied_bytes = copied_bytes.saturating_add(n as u64);
        if copied_bytes.saturating_sub(*last_emitted) >= PROGRESS_EMIT_STEP_BYTES {
            *last_emitted = *copied_bytes;
            on_progress(*copied_bytes, total_bytes);
        }
    }
    Ok(())
}

fn copy_dir_recursive(
    src: &Path,
    dst: &Path,
    copied_bytes: &mut u64,
    last_emitted: &mut u64,
    total_bytes: u64,
    on_progress: &mut impl FnMut(u64, u64),
) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|err| format!("Failed to create {}: {err}", dst.display()))?;
    let entries =
        fs::read_dir(src).map_err(|err| format!("Failed to read {}: {err}", src.display()))?;
    for entry in entries {
        let entry = entry.map_err(|err| format!("Failed to read directory entry: {err}"))?;
        let src_path = entry.path();
        let meta = match fs::symlink_metadata(&src_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let dst_path = dst.join(entry.file_name());
        if meta.is_dir() {
            copy_dir_recursive(
                &src_path,
                &dst_path,
                copied_bytes,
                last_emitted,
                total_bytes,
                on_progress,
            )?;
        } else if meta.is_file() {
            copy_file_with_progress(
                &src_path,
                &dst_path,
                copied_bytes,
                last_emitted,
                total_bytes,
                on_progress,
            )?;
        }
    }
    Ok(())
}

pub fn copy_portable_entries(
    source_dir: &Path,
    target_dir: &Path,
    total_bytes: u64,
    mut on_progress: impl FnMut(u64, u64),
) -> Result<Vec<PathBuf>, String> {
    fs::create_dir_all(target_dir)
        .map_err(|err| format!("Failed to create target directory: {err}"))?;
    let mut created_entries: Vec<PathBuf> = Vec::new();
    let mut copied_bytes = 0u64;
    let mut last_emitted = 0u64;

    for name in PORTABLE_ENTRIES {
        let src = join_rel_entry(source_dir, name);
        let meta = match fs::symlink_metadata(&src) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let dst = join_rel_entry(target_dir, name);
        let res = if meta.is_dir() {
            created_entries.push(dst.clone());
            copy_dir_recursive(
                &src,
                &dst,
                &mut copied_bytes,
                &mut last_emitted,
                total_bytes,
                &mut on_progress,
            )
        } else if meta.is_file() {
            let parent_res = dst.parent().map_or(Ok(()), |parent| {
                fs::create_dir_all(parent).map_err(|err| {
                    format!(
                        "Failed to create parent directory {}: {err}",
                        parent.display()
                    )
                })
            });
            match parent_res {
                Ok(()) => {
                    created_entries.push(dst.clone());
                    copy_file_with_progress(
                        &src,
                        &dst,
                        &mut copied_bytes,
                        &mut last_emitted,
                        total_bytes,
                        &mut on_progress,
                    )
                }
                Err(err) => Err(err),
            }
        } else {
            Ok(())
        };

        if let Err(err) = res {
            for entry in created_entries.iter().rev() {
                if entry.is_dir() {
                    let _ = fs::remove_dir_all(entry);
                } else {
                    let _ = fs::remove_file(entry);
                }
            }
            let sys_dir = target_dir.join("system");
            if let Ok(mut iter) = fs::read_dir(&sys_dir)
                && iter.next().is_none()
            {
                let _ = fs::remove_dir(&sys_dir);
            }
            return Err(err);
        }
    }

    on_progress(total_bytes, total_bytes);
    Ok(created_entries)
}

pub fn cleanup_managed_entries_preserving_config(
    old_dir: &Path,
    current_dir: &Path,
    config_dir: &Path,
) -> Result<u64, String> {
    if paths_equal(old_dir, current_dir) {
        return Err("Refusing to clean up the active Data Directory.".to_string());
    }
    if !old_dir.is_dir() {
        return Ok(0);
    }

    let reclaimed = sum_entries_size(old_dir, MANAGED_CLEANUP_ENTRIES);
    for name in MANAGED_CLEANUP_ENTRIES {
        let target = join_rel_entry(old_dir, name);
        let Ok(meta) = fs::symlink_metadata(&target) else {
            continue;
        };
        if meta.is_dir() && !meta.file_type().is_symlink() {
            fs::remove_dir_all(&target)
                .map_err(|err| format!("Failed to remove {}: {err}", target.display()))?;
        } else {
            fs::remove_file(&target)
                .map_err(|err| format!("Failed to remove {}: {err}", target.display()))?;
        }
    }

    if !paths_equal(old_dir, config_dir)
        && let Ok(mut iter) = fs::read_dir(old_dir)
        && iter.next().is_none()
    {
        let _ = fs::remove_dir(old_dir);
    }

    Ok(reclaimed)
}

fn build_data_dir_info(app: &AppHandle) -> DataDirInfo {
    let config_dir = config_dir_for_app(app);
    let default_dir = default_data_dir_for_app(app);
    let current_dir = resolve_effective_data_dir(app);
    let env_override = env_data_dir_override().is_some();
    let cfg = load_storage_config_from_dir(&config_dir);
    let is_custom = !paths_equal(&current_dir, &default_dir);

    let (previous_data_dir, previous_data_size_bytes) =
        if let Some(prev) = cfg.previous_data_dir.as_deref().map(str::trim) {
            let prev_path = PathBuf::from(prev);
            if !prev.is_empty() && !paths_equal(&prev_path, &current_dir) && prev_path.is_dir() {
                let size = sum_entries_size(&prev_path, MANAGED_CLEANUP_ENTRIES);
                if size > 0 {
                    (Some(prev_path.to_string_lossy().to_string()), size)
                } else {
                    (None, 0)
                }
            } else {
                (None, 0)
            }
        } else {
            (None, 0)
        };

    DataDirInfo {
        current_dir: current_dir.to_string_lossy().to_string(),
        default_dir: default_dir.to_string_lossy().to_string(),
        is_custom,
        env_override,
        is_dev_mode: cfg!(debug_assertions),
        previous_data_dir,
        previous_data_size_bytes,
    }
}

#[tauri::command]
pub fn get_data_dir_info(app: AppHandle) -> DataDirInfo {
    build_data_dir_info(&app)
}

#[tauri::command]
pub async fn change_data_dir(
    app: AppHandle,
    backend_manager: State<'_, BackendManager>,
    guard: State<'_, StorageMigrationGuard>,
    target_dir: String,
    mode: String,
) -> Result<DataDirMigrationResult, String> {
    let mgr = backend_manager.inner().clone();
    let migration_guard = guard.inner().clone();

    tauri::async_runtime::spawn_blocking(move || {
        let _reset = migration_guard.try_acquire()?;
        if env_data_dir_override().is_some() {
            return Err(
                "Data Directory is locked by the LORA_STUDIO_DATA_DIR environment variable."
                    .to_string(),
            );
        }

        let current_dir = resolve_effective_data_dir(&app);
        let default_dir = default_data_dir_for_app(&app);
        let config_dir = config_dir_for_app(&app);

        emit_progress(&app, "validating", "Validating target directory...", 0, 0, 5);
        let validated_target = validate_target_data_dir(&current_dir, &target_dir, &mode)?;
        let total_bytes = if mode == "move" {
            sum_entries_size(&current_dir, PORTABLE_ENTRIES)
        } else {
            0
        };

        if mode == "move"
            && let Some(free_bytes) = available_disk_bytes(&validated_target)
        {
            let required = total_bytes.saturating_add(MIGRATION_HEADROOM_BYTES);
            if free_bytes < required {
                return Err(format!(
                    "Not enough free space on target drive ({} MB free, {} MB required including buffer).",
                    free_bytes / (1024 * 1024),
                    required / (1024 * 1024)
                ));
            }
        }

        let is_dev = cfg!(debug_assertions);
        if !is_dev {
            emit_progress(
                &app,
                "stopping",
                "Stopping local Python backend...",
                0,
                total_bytes,
                10,
            );
            mgr.shutdown();
        }

        if mode == "move" {
            let target_existed = validated_target.exists();
            let app_clone = app.clone();
            let copy_res =
                copy_portable_entries(&current_dir, &validated_target, total_bytes, |copied, tot| {
                    let pct = copied
                        .saturating_mul(65)
                        .checked_div(tot)
                        .map_or(80, |p| 15 + p.min(65) as u8);
                    emit_progress(
                        &app_clone,
                        "copying",
                        "Copying database, datasets, and training runs...",
                        copied,
                        tot,
                        pct,
                    );
                });

            if let Err(err) = copy_res {
                if !target_existed {
                    let _ = fs::remove_dir_all(&validated_target);
                }
                emit_progress(&app, "error", err.clone(), 0, total_bytes, 0);
                if !is_dev {
                    mgr.start_async(app);
                }
                return Err(err);
            }
        } else if let Err(err) = fs::create_dir_all(&validated_target) {
            let msg = format!("Failed to create target directory: {err}");
            emit_progress(&app, "error", msg.clone(), 0, total_bytes, 0);
            if !is_dev {
                mgr.start_async(app);
            }
            return Err(msg);
        }

        emit_progress(
            &app,
            "switching",
            "Updating storage configuration...",
            total_bytes,
            total_bytes,
            85,
        );

        let prev_size = sum_entries_size(&current_dir, MANAGED_CLEANUP_ENTRIES);
        let prev_dir_opt = if prev_size > 0 {
            Some(current_dir.to_string_lossy().to_string())
        } else {
            None
        };

        let next_cfg = StorageBootstrapConfig {
            data_dir: if paths_equal(&validated_target, &default_dir) {
                None
            } else {
                Some(validated_target.to_string_lossy().to_string())
            },
            previous_data_dir: prev_dir_opt.clone(),
        };

        if let Err(err) = save_storage_config_to_dir(&config_dir, &next_cfg) {
            emit_progress(&app, "error", err.clone(), total_bytes, total_bytes, 0);
            if !is_dev {
                mgr.start_async(app);
            }
            return Err(err);
        }

        if !is_dev {
            emit_progress(
                &app,
                "restarting",
                "Restarting backend on the new Data Directory...",
                total_bytes,
                total_bytes,
                95,
            );
            mgr.start_async(app.clone());
        }

        emit_progress(
            &app,
            "done",
            if is_dev {
                "Data Directory updated. Restart dev backend with the new LORA_STUDIO_DATA_DIR."
            } else {
                "Data Directory switched successfully."
            },
            total_bytes,
            total_bytes,
            100,
        );

        Ok(DataDirMigrationResult {
            new_data_dir: validated_target.to_string_lossy().to_string(),
            previous_data_dir: prev_dir_opt,
            previous_data_size_bytes: prev_size,
            mode,
            requires_manual_dev_restart: is_dev,
        })
    })
    .await
    .map_err(|err| format!("Migration task failed: {err}"))?
}

#[tauri::command]
pub async fn cleanup_previous_data_dir(
    app: AppHandle,
    guard: State<'_, StorageMigrationGuard>,
) -> Result<u64, String> {
    let migration_guard = guard.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _reset = migration_guard.try_acquire()?;
        let config_dir = config_dir_for_app(&app);
        let current_dir = resolve_effective_data_dir(&app);
        let mut cfg = load_storage_config_from_dir(&config_dir);
        let Some(prev_str) = cfg.previous_data_dir.clone() else {
            return Ok(0);
        };
        let prev_path = PathBuf::from(&prev_str);
        let reclaimed =
            cleanup_managed_entries_preserving_config(&prev_path, &current_dir, &config_dir)?;
        cfg.previous_data_dir = None;
        save_storage_config_to_dir(&config_dir, &cfg)?;
        Ok(reclaimed)
    })
    .await
    .map_err(|err| format!("Cleanup task failed: {err}"))?
}

#[tauri::command]
pub fn dismiss_previous_data_dir(
    app: AppHandle,
    guard: State<'_, StorageMigrationGuard>,
) -> Result<(), String> {
    let _reset = guard.try_acquire()?;
    let config_dir = config_dir_for_app(&app);
    let mut cfg = load_storage_config_from_dir(&config_dir);
    cfg.previous_data_dir = None;
    save_storage_config_to_dir(&config_dir, &cfg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("lora_studio_storage_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn config_round_trip() {
        let tmp = make_temp_dir("roundtrip");
        let cfg = StorageBootstrapConfig {
            data_dir: Some("D:\\LoRA-Studio".to_string()),
            previous_data_dir: Some("C:\\Old".to_string()),
        };
        save_storage_config_to_dir(&tmp, &cfg).unwrap();
        let loaded = load_storage_config_from_dir(&tmp);
        assert_eq!(loaded.data_dir, cfg.data_dir);
        assert_eq!(loaded.previous_data_dir, cfg.previous_data_dir);
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn validate_target_rejects_invalid_and_nested_paths() {
        let tmp = make_temp_dir("validate");
        let current = tmp.join("current");
        fs::create_dir_all(&current).unwrap();

        assert!(validate_target_data_dir(&current, "", "move").is_err());
        assert!(validate_target_data_dir(&current, "relative/path", "move").is_err());
        assert!(
            validate_target_data_dir(
                &current,
                &format!("{}\\..\\other", current.display()),
                "move"
            )
            .is_err()
        );
        assert!(validate_target_data_dir(&current, &current.to_string_lossy(), "move").is_err());
        assert!(
            validate_target_data_dir(&current, &current.join("sub").to_string_lossy(), "move")
                .is_err()
        );
        assert!(validate_target_data_dir(&current, &tmp.to_string_lossy(), "move").is_err());

        #[cfg(target_os = "windows")]
        {
            assert!(validate_target_data_dir(&current, "C:\\", "move").is_err());
            assert!(validate_target_data_dir(&current, "D:\\data:stream", "move").is_err());
            assert!(validate_target_data_dir(&current, "D:\\CON", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\sub\\nul.txt", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\COM1", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\a*b", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\bad?dir", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\folder.", "switch").is_err());
            assert!(validate_target_data_dir(&current, "D:\\folder \\sub", "switch").is_err());
            assert!(has_invalid_windows_segment("folder "));
        }

        let target = tmp.join("target_with_db");
        fs::create_dir_all(target.join("system")).unwrap();
        fs::write(target.join("system").join("lora_studio.db"), b"db").unwrap();
        assert!(validate_target_data_dir(&current, &target.to_string_lossy(), "move").is_err());
        assert!(validate_target_data_dir(&current, &target.to_string_lossy(), "switch").is_ok());

        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn migration_guard_prevents_concurrent_access() {
        let guard = StorageMigrationGuard::default();
        let hold = guard.try_acquire().expect("first acquire should succeed");
        assert!(guard.try_acquire().is_err());
        drop(hold);
        let _reacquired = guard
            .try_acquire()
            .expect("reacquire after drop should succeed");
    }

    #[test]
    fn copy_portable_entries_skips_venvs_and_caches() {
        let tmp = make_temp_dir("copy");
        let src = tmp.join("src");
        let dst = tmp.join("dst");
        fs::create_dir_all(src.join("projects").join("p1").join("uploads")).unwrap();
        fs::create_dir_all(src.join("projects").join("p1").join("jobs")).unwrap();
        fs::create_dir_all(src.join("system").join("ml-venv")).unwrap();
        fs::create_dir_all(src.join("system").join("cache")).unwrap();
        fs::create_dir_all(src.join("system").join("catalog")).unwrap();
        fs::write(src.join("system").join("lora_studio.db"), b"sqlite").unwrap();
        fs::write(src.join("system").join("catalog").join("c.json"), b"{}").unwrap();
        fs::write(
            src.join("projects")
                .join("p1")
                .join("uploads")
                .join("a.png"),
            b"img",
        )
        .unwrap();
        fs::write(
            src.join("projects")
                .join("p1")
                .join("jobs")
                .join("out.safetensors"),
            b"lora",
        )
        .unwrap();
        fs::write(
            src.join("system").join("ml-venv").join("python.exe"),
            b"bin",
        )
        .unwrap();
        fs::write(src.join("system").join("cache").join("tmp.bin"), b"tmp").unwrap();

        let total = sum_entries_size(&src, PORTABLE_ENTRIES);
        let mut last = 0u64;
        copy_portable_entries(&src, &dst, total, |c, _| last = c).unwrap();

        assert!(dst.join("system").join("lora_studio.db").is_file());
        assert!(dst.join("system").join("catalog").join("c.json").is_file());
        assert!(
            dst.join("projects")
                .join("p1")
                .join("uploads")
                .join("a.png")
                .is_file()
        );
        assert!(
            dst.join("projects")
                .join("p1")
                .join("jobs")
                .join("out.safetensors")
                .is_file()
        );
        assert!(!dst.join("system").join("ml-venv").exists());
        assert!(!dst.join("system").join("cache").exists());
        assert_eq!(last, total);
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn cleanup_preserves_config_and_user_files() {
        let tmp = make_temp_dir("cleanup");
        let old_dir = tmp.join("old_and_config");
        let current_dir = tmp.join("new_data");
        fs::create_dir_all(old_dir.join("system").join(".venv")).unwrap();
        fs::create_dir_all(old_dir.join("projects").join("p1").join("uploads")).unwrap();
        fs::create_dir_all(&current_dir).unwrap();
        fs::write(old_dir.join("system").join("lora_studio.db"), b"db").unwrap();
        fs::write(
            old_dir
                .join("projects")
                .join("p1")
                .join("uploads")
                .join("a.png"),
            b"img",
        )
        .unwrap();
        fs::write(old_dir.join("system").join(".venv").join("py.bin"), b"py").unwrap();
        fs::write(old_dir.join(STORAGE_CONFIG_FILENAME), b"{}").unwrap();
        fs::write(old_dir.join("keep_me.txt"), b"user").unwrap();

        let reclaimed =
            cleanup_managed_entries_preserving_config(&old_dir, &current_dir, &old_dir).unwrap();
        assert!(reclaimed >= 6);
        assert!(!old_dir.join("system").exists());
        assert!(!old_dir.join("projects").exists());
        assert!(old_dir.join(STORAGE_CONFIG_FILENAME).is_file());
        assert!(old_dir.join("keep_me.txt").is_file());

        let _ = fs::remove_dir_all(tmp);
    }
}
