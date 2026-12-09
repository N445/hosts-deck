use std::fs;
use std::process::Command;

pub fn is_invocation(arguments: &[String]) -> bool {
    arguments.first().is_some_and(|first| first == "--apply")
}

pub fn run(arguments: &[String]) -> i32 {
    let Some(content) = arguments
        .get(1)
        .and_then(|source| fs::read_to_string(source).ok())
    else {
        eprintln!("usage: hosts-deck --apply <fichier>");
        return 2;
    };
    if content.trim().is_empty() {
        eprintln!("contenu vide : écriture refusée");
        return 4;
    }
    match crate::atomic_write::replace(&crate::target::system_hosts_path(), &content) {
        Ok(()) => flush_dns(),
        Err(error) => {
            eprintln!("{}", crate::explain(&error));
            5
        }
    }
}

pub fn flush_dns() -> i32 {
    for (program, arguments) in flush_commands() {
        let _ = Command::new(program).args(arguments).status();
    }
    0
}

#[cfg(all(unix, not(target_os = "macos")))]
fn flush_commands() -> Vec<(&'static str, Vec<&'static str>)> {
    vec![("resolvectl", vec!["flush-caches"])]
}

#[cfg(target_os = "macos")]
fn flush_commands() -> Vec<(&'static str, Vec<&'static str>)> {
    vec![
        ("dscacheutil", vec!["-flushcache"]),
        ("killall", vec!["-HUP", "mDNSResponder"]),
    ]
}

#[cfg(windows)]
fn flush_commands() -> Vec<(&'static str, Vec<&'static str>)> {
    vec![("ipconfig", vec!["/flushdns"])]
}
