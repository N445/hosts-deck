// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if hosts_deck_lib::helper::is_invocation(&arguments) {
        std::process::exit(hosts_deck_lib::helper::run(&arguments));
    }
    // Sous pkexec seul le helper --apply doit tourner : jamais l'interface en root.
    if std::env::var_os("PKEXEC_UID").is_some() {
        std::process::exit(1);
    }
    hosts_deck_lib::run()
}
