use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;

use crate::process;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModEntry {
    pub file_name: String,
    pub display_name: String,
    pub kind: String,
    pub enabled: bool,
    pub size_bytes: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModsState {
    pub folder: PathBuf,
    pub folder_exists: bool,
    pub ultrawide_ini: PathBuf,
    pub ultrawide_ini_exists: bool,
    pub mods: Vec<ModEntry>,
}

fn mods_dir(larp_exe: &Path) -> Result<PathBuf> {
    let root = process::runtime_dir(larp_exe)?;
    Ok(root.join("mods"))
}

fn ultrawide_ini_path(larp_exe: &Path) -> Result<PathBuf> {
    let root = process::runtime_dir(larp_exe)?;
    Ok(root.join("ultrawide").join("uw-options.ini"))
}

fn classify_mod(file_name: &str) -> Option<(bool, String, &'static str)> {
    let lower = file_name.to_ascii_lowercase();
    let (enabled, base) = if let Some(b) = lower.strip_suffix(".disabled") {
        (false, b)
    } else {
        (true, lower.as_str())
    };
    let kind = if base == "vicehook.dll" {
        "Plugin Host"
    } else if base.ends_with(".asi") {
        "ASI Script"
    } else if base.ends_with(".dll") {
        "Native DLL"
    } else {
        return None;
    };
    let clean_len = if enabled { file_name.len() } else { file_name.len() - ".disabled".len() };
    let display = file_name[..clean_len].to_owned();
    Some((enabled, display, kind))
}

pub fn list(larp_exe: &Path) -> Result<ModsState> {
    let folder = mods_dir(larp_exe)?;
    let folder_exists = folder.is_dir();
    let ultrawide_ini = ultrawide_ini_path(larp_exe)?;
    let ultrawide_ini_exists = ultrawide_ini.is_file();
    let mut mods = Vec::new();
    if folder_exists {
        for entry in fs::read_dir(&folder).with_context(|| format!("Reading {}", folder.display()))? {
            let entry = entry?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Some((enabled, display_name, kind)) = classify_mod(name) else {
                continue;
            };
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            mods.push(ModEntry {
                file_name: name.to_owned(),
                display_name,
                kind: kind.to_owned(),
                enabled,
                size_bytes,
            });
        }
    }
    mods.sort_by(|a, b| {
        a.display_name
            .to_ascii_lowercase()
            .cmp(&b.display_name.to_ascii_lowercase())
    });
    Ok(ModsState {
        folder,
        folder_exists,
        ultrawide_ini,
        ultrawide_ini_exists,
        mods,
    })
}

pub fn toggle(larp_exe: &Path, file_name: &str, enable: bool) -> Result<ModsState> {
    ensure!(
        !file_name.is_empty() && !file_name.contains(['/', '\\', ':', '\0']) && file_name != "." && file_name != "..",
        "Invalid mod file name"
    );
    let folder = mods_dir(larp_exe)?;
    let current = folder.join(file_name);
    ensure!(current.is_file(), "Mod file not found: {}", current.display());
    let Some((currently_enabled, _, _)) = classify_mod(file_name) else {
        bail!("Unsupported mod file type");
    };
    if currently_enabled != enable {
        let target_name = if enable {
            file_name
                .strip_suffix(".disabled")
                .or_else(|| file_name.strip_suffix(".DISABLED"))
                .context("Invalid disabled mod name")?
                .to_owned()
        } else {
            format!("{file_name}.disabled")
        };
        let target = folder.join(&target_name);
        ensure!(!target.exists(), "Target file already exists: {target_name}");
        fs::rename(&current, &target)
            .with_context(|| format!("Renaming {} to {}", current.display(), target.display()))?;
    }
    list(larp_exe)
}

pub fn open_folder(larp_exe: &Path) -> Result<()> {
    let folder = mods_dir(larp_exe)?;
    fs::create_dir_all(&folder).with_context(|| format!("Creating {}", folder.display()))?;
    let explorer = std::env::var_os("WINDIR")
        .map(PathBuf::from)
        .context("The Windows folder could not be located")?
        .join("explorer.exe");
    process::command(explorer)
        .arg(&folder)
        .spawn()
        .context("Opening the mods folder")?;
    Ok(())
}

pub fn open_ultrawide(larp_exe: &Path) -> Result<()> {
    let ini = ultrawide_ini_path(larp_exe)?;
    let target = if ini.is_file() {
        ini
    } else if let Some(parent) = ini.parent() {
        fs::create_dir_all(parent).with_context(|| format!("Creating {}", parent.display()))?;
        parent.to_path_buf()
    } else {
        bail!("Could not resolve ultrawide folder");
    };
    let explorer = std::env::var_os("WINDIR")
        .map(PathBuf::from)
        .context("The Windows folder could not be located")?
        .join("explorer.exe");
    process::command(explorer)
        .arg(&target)
        .spawn()
        .context("Opening VI-Ultrawide settings")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::classify_mod;

    #[test]
    fn classifies_enabled_and_disabled_mods() {
        assert_eq!(classify_mod("ViceHook.dll"), Some((true, "ViceHook.dll".into(), "Plugin Host")));
        assert_eq!(classify_mod("Trainer.asi"), Some((true, "Trainer.asi".into(), "ASI Script")));
        assert_eq!(classify_mod("Menu.dll.disabled"), Some((false, "Menu.dll".into(), "Native DLL")));
        assert_eq!(classify_mod("notes.txt"), None);
    }
}
