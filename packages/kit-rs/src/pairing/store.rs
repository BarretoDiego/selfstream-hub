use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::pairing::crypto::random_hex;
use crate::pairing::server::{DeviceRole, StoredDevice};

/// Persistence interface for paired devices (storing ONLY SHA-256 token hashes).
pub trait DeviceStore: Send + Sync {
    fn load(&self) -> Result<Vec<StoredDevice>, String>;
    fn save(&self, devices: &[StoredDevice]) -> Result<(), String>;
}

/// In-memory [`DeviceStore`].
#[derive(Default)]
pub struct MemoryStore {
    devices: Mutex<Vec<StoredDevice>>,
}

impl MemoryStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl DeviceStore for MemoryStore {
    fn load(&self) -> Result<Vec<StoredDevice>, String> {
        let guard = self.devices.lock().map_err(|_| "store mutex poisoned")?;
        Ok(guard.clone())
    }

    fn save(&self, devices: &[StoredDevice]) -> Result<(), String> {
        let mut guard = self.devices.lock().map_err(|_| "store mutex poisoned")?;
        *guard = devices.to_vec();
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
struct DevicesFile {
    version: u32,
    devices: Vec<StoredDevice>,
}

/// Atomic JSON file [`DeviceStore`] enforcing Unix mode `0600` (dir `0700`),
/// compatible with `@barreto-suite/kit` and `kit-go` `devices.json`.
pub struct JsonFileStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl JsonFileStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            lock: Mutex::new(()),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl DeviceStore for JsonFileStore {
    fn load(&self) -> Result<Vec<StoredDevice>, String> {
        let _guard = self.lock.lock().map_err(|_| "store mutex poisoned")?;
        let raw = match fs::read_to_string(&self.path) {
            Ok(s) => s,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("read {}: {e}", self.path.display())),
        };
        let parsed: DevicesFile = match serde_json::from_str(&raw) {
            Ok(p) => p,
            Err(_) => return Ok(Vec::new()),
        };
        Ok(parsed
            .devices
            .into_iter()
            .filter(|d| {
                !d.device.id.is_empty()
                    && !d.token_hash.is_empty()
                    && matches!(d.device.role, DeviceRole::Owner | DeviceRole::Friend)
            })
            .collect())
    }

    fn save(&self, devices: &[StoredDevice]) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "store mutex poisoned")?;
        if let Some(parent) = self.path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("create_dir_all {}: {e}", parent.display()))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(parent, fs::Permissions::from_mode(0o700));
                }
            }
        }

        let file = DevicesFile {
            version: 2,
            devices: devices.to_vec(),
        };
        let mut json =
            serde_json::to_string_pretty(&file).map_err(|e| format!("serialize devices: {e}"))?;
        json.push('\n');

        let tmp_name = format!(
            "{}.{}.{}.tmp",
            self.path.display(),
            std::process::id(),
            random_hex(4)
        );
        let tmp_path = PathBuf::from(&tmp_name);

        write_file_0600(&tmp_path, json.as_bytes())?;
        if let Err(e) = fs::rename(&tmp_path, &self.path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("rename to {}: {e}", self.path.display()));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&self.path, fs::Permissions::from_mode(0o600))
                .map_err(|e| format!("chmod 0600 {}: {e}", self.path.display()))?;
        }
        Ok(())
    }
}

fn write_file_0600(path: &Path, data: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts
        .open(path)
        .map_err(|e| format!("open {}: {e}", path.display()))?;
    f.write_all(data)
        .map_err(|e| format!("write {}: {e}", path.display()))?;
    f.sync_all()
        .map_err(|e| format!("sync {}: {e}", path.display()))?;
    Ok(())
}
