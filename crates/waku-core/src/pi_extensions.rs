//! Paths to small Pi extensions shipped inside the Waku app bundle.

use std::path::PathBuf;

use anyhow::{Context as _, bail};

pub fn ask_user_extension_path() -> anyhow::Result<PathBuf> {
    let executable = std::env::var_os(crate::APP_EXECUTABLE_ENV)
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .map(Ok)
        .unwrap_or_else(|| {
            std::env::current_exe().context("Waku executable path is unavailable")
        })?;
    let path = executable
        .parent()
        .and_then(|macos| macos.parent())
        .map(|contents| contents.join("Resources/pi-extensions/ask-user.ts"))
        .ok_or_else(|| anyhow::anyhow!("Waku app bundle is malformed"))?;
    if !path.is_file() {
        bail!("Waku Ask User extension is missing from this Waku build")
    }
    Ok(path)
}
