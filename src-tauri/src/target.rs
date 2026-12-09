use std::path::PathBuf;

pub fn hosts_path() -> PathBuf {
    match std::env::var_os("HOSTS_DECK_TARGET") {
        Some(path) => PathBuf::from(path),
        None => system_hosts_path(),
    }
}

#[cfg(windows)]
pub fn system_hosts_path() -> PathBuf {
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_owned());
    PathBuf::from(root).join("System32\\drivers\\etc\\hosts")
}

#[cfg(not(windows))]
pub fn system_hosts_path() -> PathBuf {
    PathBuf::from("/etc/hosts")
}

pub fn data_directory() -> PathBuf {
    data_base().join("hosts-deck")
}

#[cfg(windows)]
fn data_base() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}

#[cfg(target_os = "macos")]
fn data_base() -> PathBuf {
    home().join("Library/Application Support")
}

#[cfg(all(unix, not(target_os = "macos")))]
fn data_base() -> PathBuf {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home().join(".local/share"))
}

#[cfg(unix)]
fn home() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}
