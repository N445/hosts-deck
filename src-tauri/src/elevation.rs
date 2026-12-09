use std::path::Path;
use std::process::Command;

pub enum Elevated {
    Applied,
    Cancelled,
    Failed(String),
}

pub fn run(staged: &Path) -> Elevated {
    match std::env::current_exe() {
        Ok(executable) => platform_run(&executable, staged),
        Err(_) => Elevated::Failed("chemin de l'exécutable introuvable".to_owned()),
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform_run(executable: &Path, staged: &Path) -> Elevated {
    let output = Command::new("pkexec")
        .arg(executable)
        .arg("--apply")
        .arg(staged)
        .output();
    match output.map(|output| {
        (
            output.status.code(),
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        )
    }) {
        Err(error) => Elevated::Failed(format!("pkexec introuvable : {error}")),
        Ok((Some(0), _)) => Elevated::Applied,
        Ok((Some(126), _)) => Elevated::Cancelled,
        Ok((Some(127), _)) => {
            Elevated::Failed("mot de passe refusé ou autorisation refusée par polkit".to_owned())
        }
        Ok((_, stderr)) => Elevated::Failed(stderr),
    }
}

#[cfg(target_os = "macos")]
fn platform_run(executable: &Path, staged: &Path) -> Elevated {
    let shell = format!(
        "{} --apply {}",
        shell_quote(&executable.to_string_lossy()),
        shell_quote(&staged.to_string_lossy())
    );
    let script = format!(
        "do shell script \"{}\" with administrator privileges",
        shell.replace('\\', "\\\\").replace('"', "\\\"")
    );
    match Command::new("osascript").arg("-e").arg(script).output() {
        Err(error) => Elevated::Failed(format!("osascript introuvable : {error}")),
        Ok(output) if output.status.success() => Elevated::Applied,
        Ok(output) => failure_or_cancel(&String::from_utf8_lossy(&output.stderr)),
    }
}

#[cfg(target_os = "macos")]
fn failure_or_cancel(stderr: &str) -> Elevated {
    match stderr.contains("-128") {
        true => Elevated::Cancelled,
        false => Elevated::Failed(stderr.trim().to_owned()),
    }
}

#[cfg(target_os = "macos")]
fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

#[cfg(windows)]
fn platform_run(executable: &Path, staged: &Path) -> Elevated {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let quote = |path: &Path| path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "try {{ $p = Start-Process -FilePath '{}' -ArgumentList '--apply','\"{}\"' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode }} catch {{ exit 1223 }}",
        quote(executable),
        quote(staged)
    );
    let status = Command::new("powershell")
        .args(["-NoProfile", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    match status.map(|status| status.code()) {
        Err(error) => Elevated::Failed(format!("powershell introuvable : {error}")),
        Ok(Some(0)) => Elevated::Applied,
        Ok(Some(1223)) => Elevated::Cancelled,
        Ok(code) => Elevated::Failed(format!("écriture refusée (code {code:?})")),
    }
}
