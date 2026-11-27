//! Device token storage in the OS vault (Keychain, Secret Service, Credential Manager).

use std::sync::Mutex;

use crate::ShellError;

/// Where the per-device token lives. The token never touches disk in clear or the webview.
pub trait TokenVault: Send + Sync {
    fn load(&self) -> Result<Option<String>, ShellError>;
    fn store(&self, token: &str) -> Result<(), ShellError>;
    fn clear(&self) -> Result<(), ShellError>;
}

/// OS vault entry `service = <bundle identifier>`, `account = device-token`.
pub struct OsVault {
    service: String,
}

impl OsVault {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    fn entry(&self) -> Result<keyring::Entry, ShellError> {
        Ok(keyring::Entry::new(&self.service, "device-token")?)
    }
}

impl TokenVault for OsVault {
    fn load(&self) -> Result<Option<String>, ShellError> {
        match self.entry()?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn store(&self, token: &str) -> Result<(), ShellError> {
        Ok(self.entry()?.set_password(token)?)
    }

    fn clear(&self) -> Result<(), ShellError> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
}

/// In-memory vault for tests and `DEMO_MODE`.
#[derive(Default)]
pub struct MemoryVault(Mutex<Option<String>>);

impl TokenVault for MemoryVault {
    fn load(&self) -> Result<Option<String>, ShellError> {
        Ok(self.0.lock().unwrap_or_else(|e| e.into_inner()).clone())
    }

    fn store(&self, token: &str) -> Result<(), ShellError> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(token.to_string());
        Ok(())
    }

    fn clear(&self) -> Result<(), ShellError> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
        Ok(())
    }
}
