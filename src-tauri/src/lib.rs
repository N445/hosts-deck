mod atomic_write;
mod backup;
mod elevation;
pub mod helper;
mod target;

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use elevation::Elevated;
use serde::Serialize;

#[derive(Serialize)]
struct HostsFile {
    path: String,
    content: String,
}

#[derive(Serialize)]
#[serde(tag = "kind", content = "detail")]
enum ApplyOutcome {
    Applied,
    Cancelled,
    ExternallyModified,
    Failed(String),
}

#[tauri::command]
fn read_hosts() -> Result<HostsFile, String> {
    let path = target::hosts_path();
    let bytes = fs::read(&path)
        .map_err(|error| format!("{} illisible : {}", path.display(), explain(&error)))?;
    let content = String::from_utf8(bytes).map_err(|_| {
        format!("{} n'est pas encodé en UTF-8 : l'app refuse de le modifier pour ne pas abîmer ses caractères accentués. Convertissez-le en UTF-8 puis réessayez.", path.display())
    })?;
    Ok(HostsFile {
        path: path.display().to_string(),
        content,
    })
}

#[tauri::command]
async fn apply_hosts(content: String, expected: String) -> ApplyOutcome {
    if content.trim().is_empty() {
        return ApplyOutcome::Failed("contenu vide : écriture refusée".to_owned());
    }
    let path = target::hosts_path();
    let on_disk = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) => {
            return ApplyOutcome::Failed(format!(
                "relecture impossible avant écriture : {}",
                explain(&error)
            ));
        }
    };
    if on_disk != expected {
        return ApplyOutcome::ExternallyModified;
    }
    let backup = match backup::store(&on_disk) {
        Ok(backup) => backup,
        Err(error) => {
            return ApplyOutcome::Failed(format!(
                "sauvegarde impossible, rien n'a été écrit : {}",
                explain(&error)
            ));
        }
    };
    let outcome = write(&path, &content);
    if !matches!(outcome, ApplyOutcome::Applied) {
        backup::discard(backup);
    }
    outcome
}

#[tauri::command]
fn list_backups() -> Vec<String> {
    backup::listed()
        .iter()
        .map(|path| path.display().to_string())
        .collect()
}

#[tauri::command]
fn read_backup(path: String) -> Result<String, String> {
    let known = backup::listed()
        .iter()
        .any(|listed| listed.display().to_string() == path);
    match known {
        true => fs::read_to_string(&path).map_err(|error| explain(&error)),
        false => Err("sauvegarde inconnue".to_owned()),
    }
}

#[tauri::command]
async fn resolve_host(host: String) -> Result<Vec<String>, String> {
    let lookup = tauri::async_runtime::spawn_blocking(move || {
        use std::net::ToSocketAddrs;
        let mut ips: Vec<String> = Vec::new();
        for address in (host.as_str(), 0).to_socket_addrs()? {
            let ip = address.ip().to_string();
            if !ips.contains(&ip) {
                ips.push(ip);
            }
        }
        Ok::<_, io::Error>(ips)
    });
    match lookup.await {
        Ok(result) => result.map_err(|error| error.to_string()),
        Err(error) => Err(error.to_string()),
    }
}

fn write(path: &Path, content: &str) -> ApplyOutcome {
    if atomic_write::is_writable(path) {
        return write_directly(path, content);
    }
    if path != target::system_hosts_path() {
        return ApplyOutcome::Failed(format!(
            "{} n'est pas inscriptible, et l'écriture avec mot de passe ne vise que le fichier hosts du système.",
            path.display()
        ));
    }
    write_elevated(content)
}

fn write_directly(path: &Path, content: &str) -> ApplyOutcome {
    match atomic_write::replace(path, content) {
        Ok(()) => {
            helper::flush_dns();
            ApplyOutcome::Applied
        }
        Err(error) => ApplyOutcome::Failed(explain(&error)),
    }
}

fn write_elevated(content: &str) -> ApplyOutcome {
    let staged: PathBuf = target::data_directory().join("staged-hosts");
    let written =
        fs::create_dir_all(target::data_directory()).and_then(|()| fs::write(&staged, content));
    if let Err(error) = written {
        return ApplyOutcome::Failed(explain(&error));
    }
    let outcome = elevation::run(&staged);
    let _ = fs::remove_file(&staged);
    match outcome {
        Elevated::Applied => ApplyOutcome::Applied,
        Elevated::Cancelled => ApplyOutcome::Cancelled,
        Elevated::Failed(reason) => ApplyOutcome::Failed(reason),
    }
}

pub fn explain(error: &io::Error) -> String {
    let reason = match (error.raw_os_error(), cfg!(windows)) {
        (Some(1), false) => {
            "fichier protégé (attribut immuable ?) : essayez `sudo chattr -i` sur le fichier"
        }
        (Some(13), false) | (Some(5), true) => "accès refusé",
        (Some(16), false) => {
            "fichier monté depuis l'extérieur (conteneur ?), remplacement impossible"
        }
        (Some(30), false) => "système de fichiers en lecture seule",
        (Some(32), true) | (Some(33), true) => {
            "fichier verrouillé par un autre programme (antivirus ?)"
        }
        _ => "",
    };
    match reason.is_empty() {
        true => error.to_string(),
        false => format!("{reason} ({error})"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            read_hosts,
            apply_hosts,
            list_backups,
            read_backup,
            resolve_host
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str, content: &[u8]) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("hosts-deck-test-{}-{name}", std::process::id()));
        fs::write(&path, content).unwrap();
        path
    }

    fn apply(content: &str, expected: &str) -> ApplyOutcome {
        tauri::async_runtime::block_on(apply_hosts(content.to_owned(), expected.to_owned()))
    }

    #[test]
    fn guards_the_target_file() {
        let path = scratch("hosts", b"127.0.0.1 a.local\n");
        let backups = scratch("data", b"");
        fs::remove_file(&backups).unwrap();
        unsafe {
            std::env::set_var("HOSTS_DECK_TARGET", &path);
            std::env::set_var("XDG_DATA_HOME", &backups);
        }

        assert!(matches!(
            apply("  \n", "127.0.0.1 a.local\n"),
            ApplyOutcome::Failed(_)
        ));
        assert!(matches!(
            apply("127.0.0.1 b.local\n", "autre chose"),
            ApplyOutcome::ExternallyModified
        ));
        assert!(matches!(
            apply("127.0.0.1 b.local\n", "127.0.0.1 a.local\n"),
            ApplyOutcome::Applied
        ));
        assert_eq!(fs::read_to_string(&path).unwrap(), "127.0.0.1 b.local\n");
        assert_eq!(backup::listed().len(), 1);

        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();
        let refused = apply("127.0.0.1 c.local\n", "127.0.0.1 b.local\n");
        assert!(
            matches!(refused, ApplyOutcome::Failed(ref reason) if reason.contains("inscriptible"))
        );
        assert_eq!(backup::listed().len(), 1);

        unsafe { std::env::set_var("HOSTS_DECK_TARGET", scratch("latin1", b"# caf\xe9\n")) };
        assert!(read_hosts().is_err());
    }
}
