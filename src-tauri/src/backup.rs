use std::fs;
use std::io;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const KEPT: usize = 30;

pub fn store(content: &str) -> io::Result<Option<PathBuf>> {
    let directory = directory()?;
    let latest = listed().into_iter().next();
    if latest
        .and_then(|path| fs::read_to_string(path).ok())
        .as_deref()
        == Some(content)
    {
        return Ok(None);
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0);
    let path = directory.join(format!("hosts-{millis}"));
    fs::write(&path, content)?;
    for old in listed().into_iter().skip(KEPT) {
        let _ = fs::remove_file(old);
    }
    Ok(Some(path))
}

pub fn discard(backup: Option<PathBuf>) {
    if let Some(path) = backup {
        let _ = fs::remove_file(path);
    }
}

pub fn listed() -> Vec<PathBuf> {
    let Ok(entries) = directory().and_then(fs::read_dir) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    paths.reverse();
    paths
}

fn directory() -> io::Result<PathBuf> {
    let path = crate::target::data_directory().join("backups");
    fs::create_dir_all(&path)?;
    Ok(path)
}
