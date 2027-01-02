use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

pub const UV_SYNC_ARGS: &[&str] = &[
    "sync",
    "--locked",
    "--no-dev",
    "--no-editable",
    "--reinstall-package",
    "backend",
];

const MANIFEST_FILES: &[&str] = &["pyproject.toml", "uv.lock", ".python-version"];
const READ_BUF_SIZE: usize = 16 * 1024;

struct Fnv1a64(u64);

impl Fnv1a64 {
    const OFFSET_BASIS: u64 = 0xcbf2_9ce4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01b3;

    fn new() -> Self {
        Self(Self::OFFSET_BASIS)
    }

    fn update(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.0 ^= u64::from(byte);
            self.0 = self.0.wrapping_mul(Self::PRIME);
        }
    }

    fn finish(self) -> u64 {
        self.0
    }
}

fn is_bytecode_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pyc") || ext.eq_ignore_ascii_case("pyo"))
}

fn collect_src_files(
    dir: &Path,
    rel_prefix: &str,
    out: &mut Vec<(String, PathBuf)>,
) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        let path = entry.path();
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{rel_prefix}/{name}")
        };
        if meta.is_dir() {
            if name == "__pycache__" {
                continue;
            }
            collect_src_files(&path, &rel, out)?;
        } else if meta.is_file() && !is_bytecode_file(&path) {
            out.push((rel, path));
        }
    }
    Ok(())
}

pub fn compute_backend_fingerprint(backend_dir: &Path) -> io::Result<u64> {
    let mut entries: Vec<(String, PathBuf)> = Vec::new();

    for manifest in MANIFEST_FILES {
        let path = backend_dir.join(manifest);
        if let Ok(meta) = fs::symlink_metadata(&path)
            && meta.is_file()
            && !meta.file_type().is_symlink()
        {
            entries.push(((*manifest).to_string(), path));
        }
    }

    let src_dir = backend_dir.join("src");
    if let Ok(meta) = fs::symlink_metadata(&src_dir)
        && meta.is_dir()
        && !meta.file_type().is_symlink()
    {
        collect_src_files(&src_dir, "src", &mut entries)?;
    }

    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut hasher = Fnv1a64::new();
    let mut buf = [0u8; READ_BUF_SIZE];
    for (rel_path, full_path) in entries {
        hasher.update(rel_path.as_bytes());
        hasher.update(&[0u8]);
        let mut file = File::open(full_path)?;
        let mut len: u64 = 0;
        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            len = len.saturating_add(n as u64);
        }
        hasher.update(&len.to_le_bytes());
        hasher.update(&[0xffu8]);
    }

    Ok(hasher.finish())
}

pub fn compute_backend_stamp(version: &str, backend_dir: Option<&Path>) -> String {
    if let Some(dir) = backend_dir
        && let Ok(fp) = compute_backend_fingerprint(dir)
    {
        return format!("{version}:{fp:016x}");
    }
    version.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempBackendDir(PathBuf);

    impl TempBackendDir {
        fn new(label: &str) -> Self {
            let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "lora_studio_backend_stamp_{label}_{}_{id}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(dir.join("src").join("backend")).expect("create temp backend dir");
            fs::write(
                dir.join("pyproject.toml"),
                "[project]\nname = \"backend\"\n",
            )
            .unwrap();
            fs::write(dir.join("uv.lock"), "version = 1\n").unwrap();
            fs::write(dir.join(".python-version"), "3.14\n").unwrap();
            fs::write(
                dir.join("src").join("backend").join("app.py"),
                "print('v1')\n",
            )
            .unwrap();
            Self(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempBackendDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn stamp_is_deterministic_and_differs_from_bare_version() {
        let tmp = TempBackendDir::new("deterministic");
        let stamp_a = compute_backend_stamp("1.14.0", Some(tmp.path()));
        let stamp_b = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_eq!(stamp_a, stamp_b);
        assert_ne!(stamp_a, "1.14.0");
        let (ver, hex) = stamp_a.split_once(':').expect("expected version:hash");
        assert_eq!(ver, "1.14.0");
        assert_eq!(hex.len(), 16);
        assert!(hex.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn stamp_changes_on_python_source_edit_add_delete_and_lockfile_edit() {
        let tmp = TempBackendDir::new("changes");
        let initial = compute_backend_stamp("1.14.0", Some(tmp.path()));

        let app_py = tmp.path().join("src").join("backend").join("app.py");
        fs::write(&app_py, "print('v2')\n").unwrap();
        let after_edit = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_ne!(initial, after_edit);

        let extra_py = tmp.path().join("src").join("backend").join("extra.py");
        fs::write(&extra_py, "x = 1\n").unwrap();
        let after_add = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_ne!(after_edit, after_add);

        fs::remove_file(&extra_py).unwrap();
        let after_delete = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_eq!(after_edit, after_delete);

        fs::write(tmp.path().join("uv.lock"), "version = 2\n").unwrap();
        let after_lock = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_ne!(after_edit, after_lock);
    }

    #[test]
    fn stamp_ignores_pycache_and_bytecode_files() {
        let tmp = TempBackendDir::new("pycache");
        let before = compute_backend_stamp("1.14.0", Some(tmp.path()));

        let pycache = tmp.path().join("src").join("backend").join("__pycache__");
        fs::create_dir_all(&pycache).unwrap();
        fs::write(pycache.join("app.cpython-314.pyc"), b"\x00\x01\x02").unwrap();
        fs::write(
            tmp.path().join("src").join("backend").join("foo.pyo"),
            b"\x03",
        )
        .unwrap();

        let after = compute_backend_stamp("1.14.0", Some(tmp.path()));
        assert_eq!(before, after);
    }

    #[test]
    fn uv_sync_args_reinstall_backend_package() {
        assert!(UV_SYNC_ARGS.contains(&"--no-editable"));
        let idx = UV_SYNC_ARGS
            .iter()
            .position(|arg| *arg == "--reinstall-package")
            .expect("expected --reinstall-package flag");
        assert_eq!(UV_SYNC_ARGS.get(idx + 1), Some(&"backend"));
    }
}
