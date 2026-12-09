use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

const ATTEMPTS: u32 = 5;

pub fn replace(target: &Path, content: &str) -> io::Result<()> {
    let resolved = fs::canonicalize(target).unwrap_or_else(|_| target.to_owned());
    let directory = resolved
        .parent()
        .ok_or_else(|| io::Error::other("dossier parent introuvable"))?;
    let temporary = directory.join(format!(".hosts-deck.{}", std::process::id()));
    let outcome = write_then_rename(&temporary, &resolved, content);
    if outcome.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    outcome
}

fn write_then_rename(temporary: &Path, resolved: &Path, content: &str) -> io::Result<()> {
    let mut file = File::create(temporary)?;
    file.write_all(content.as_bytes())?;
    copy_ownership_and_mode(resolved, temporary)?;
    file.sync_all()?;
    drop(file);
    rename_with_retry(temporary, resolved)
}

fn rename_with_retry(temporary: &Path, resolved: &Path) -> io::Result<()> {
    let mut attempt = 1;
    loop {
        match fs::rename(temporary, resolved) {
            Err(_) if attempt < ATTEMPTS => attempt += 1,
            outcome => return outcome,
        }
        // Les antivirus Windows verrouillent brièvement le fichier hosts après chaque écriture.
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
}

#[cfg(unix)]
fn copy_ownership_and_mode(resolved: &Path, temporary: &Path) -> io::Result<()> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt, chown};
    let Ok(original) = fs::metadata(resolved) else {
        return Ok(());
    };
    fs::set_permissions(
        temporary,
        fs::Permissions::from_mode(original.mode() & 0o7777),
    )?;
    match chown(temporary, Some(original.uid()), Some(original.gid())) {
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied => Ok(()),
        outcome => outcome,
    }
}

#[cfg(not(unix))]
fn copy_ownership_and_mode(_resolved: &Path, _temporary: &Path) -> io::Result<()> {
    Ok(())
}

pub fn is_writable(target: &Path) -> bool {
    fs::OpenOptions::new().append(true).open(target).is_ok()
}
