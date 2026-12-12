//! Envoi des factures et devis : chaque canal OUVRE l'application correspondante,
//! message pré-rempli et PDF prêt. C'est toi qui relis et appuies sur Envoyer.
//!
//! - Mail : brouillon créé dans Apple Mail (AppleScript), destinataire, objet,
//!   texte et PDF joint. Si Mail refuse le pilotage, Mail s'ouvre quand même avec
//!   le PDF joint et le texte est copié dans le presse-papier.
//! - Messages : conversation ouverte via un lien `sms:` (numéro + texte),
//!   le PDF est copié dans le presse-papier (⌘V pour le joindre).
//! - WhatsApp : conversation ouverte via `whatsapp://send` (ou WhatsApp Web si
//!   l'app n'est pas installée), le PDF est copié dans le presse-papier.
//!
//! Aucun mot de passe n'est stocké dans l'application.

use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager};

const MAIL_DRAFT_SCRIPT: &str = r#"
on run argv
	set theSubject to item 1 of argv
	set theBody to item 2 of argv
	set theAttachment to (POSIX file (item 3 of argv)) as alias
	tell application "Mail"
		activate
		set newMessage to make new outgoing message with properties {subject:theSubject, content:theBody & return & return, visible:true}
		tell newMessage
			repeat with i from 4 to (count of argv)
				make new to recipient at end of to recipients with properties {address:(item i of argv)}
			end repeat
			make new attachment with properties {file name:theAttachment} at after the last paragraph
		end tell
	end tell
end run
"#;

/// Met un FICHIER dans le presse-papier (comme ⌘C dans le Finder)
const CLIPBOARD_FILE_JXA: &str = r#"
ObjC.import('AppKit');
function run(argv) {
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  var url = $.NSURL.fileURLWithPath(argv[0]);
  return pb.writeObjects($.NSArray.arrayWithObject(url)) ? "ok" : "fail";
}
"#;

/// Met du TEXTE dans le presse-papier (accents compris)
const CLIPBOARD_TEXT_SCRIPT: &str = r#"
on run argv
	set the clipboard to (item 1 of argv)
end run
"#;

/// Nom de fichier sans caractères gênants (slash, deux-points…)
fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "document.pdf".to_string()
    } else {
        trimmed.to_string()
    }
}

fn ensure_macos() -> Result<(), String> {
    if cfg!(target_os = "macos") {
        Ok(())
    } else {
        Err("L'envoi n'est disponible que sur macOS.".to_string())
    }
}

/// Lance un script (AppleScript ou JavaScript for Automation) et traduit les erreurs courantes
fn run_osascript(script: &str, javascript: bool, args: &[&str], app_name: &str) -> Result<String, String> {
    let mut command = Command::new("osascript");
    if javascript {
        command.arg("-l").arg("JavaScript");
    }
    let output = command
        .arg("-e")
        .arg(script)
        .args(args)
        .output()
        .map_err(|e| format!("Impossible de lancer osascript : {}", e))?;

    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
    }

    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if stderr.contains("-1743") || stderr.contains("Not authorized") {
        return Err(format!(
            "Ardoise n'a pas l'autorisation de piloter {app}. Ouvre Réglages Système > \
             Confidentialité et sécurité > Automatisation, et coche {app} sous Ardoise.",
            app = app_name
        ));
    }
    Err(format!("{} a renvoyé une erreur : {}", app_name, stderr.trim()))
}

fn copy_file_to_clipboard(path: &str) -> Result<(), String> {
    let result = run_osascript(CLIPBOARD_FILE_JXA, true, &[path], "le presse-papier")?;
    if result == "ok" {
        Ok(())
    } else {
        Err("Impossible de copier le PDF dans le presse-papier.".to_string())
    }
}

fn copy_text_to_clipboard(text: &str) -> Result<(), String> {
    run_osascript(CLIPBOARD_TEXT_SCRIPT, false, &[text], "le presse-papier").map(|_| ())
}

/// `open <cible>` ; renvoie false si macOS n'a pas pu l'ouvrir
fn open_target(args: &[&str]) -> bool {
    Command::new("open")
        .args(args)
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

/// Numéro au format international sans le "+" (ex. 06 12 34 56 78 -> 33612345678)
pub fn normalize_phone(phone: &str) -> String {
    let trimmed = phone.trim();
    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    if trimmed.starts_with('+') {
        digits
    } else if let Some(rest) = digits.strip_prefix("00") {
        rest.to_string()
    } else if digits.len() == 10 && digits.starts_with('0') {
        format!("33{}", &digits[1..])
    } else {
        digits
    }
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char)
            }
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

fn existing_file(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!("Fichier introuvable : {}", path.display()))
    }
}

fn valid_phone(phone: &str) -> Result<String, String> {
    let digits = normalize_phone(phone);
    if digits.len() < 8 {
        Err("Numéro de téléphone invalide.".to_string())
    } else {
        Ok(digits)
    }
}

/// Écrit le PDF dans le dossier cache de l'app et renvoie son chemin
#[tauri::command]
pub async fn prepare_outgoing_file(
    app: AppHandle,
    file_name: String,
    contents: Vec<u8>,
) -> Result<String, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Dossier cache introuvable : {}", e))?
        .join("envois");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Création du dossier impossible : {}", e))?;
    let path = dir.join(sanitize_file_name(&file_name));
    std::fs::write(&path, contents).map_err(|e| format!("Écriture du PDF impossible : {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

/// Ouvre un brouillon dans Apple Mail. Renvoie "draft" (brouillon complet)
/// ou "fallback" (Mail ouvert avec le PDF, texte copié dans le presse-papier).
#[tauri::command]
pub async fn open_mail_draft(
    recipients: Vec<String>,
    subject: String,
    body: String,
    attachment: String,
) -> Result<String, String> {
    ensure_macos()?;
    let attachment = existing_file(&attachment)?;
    let attachment_str = attachment.to_string_lossy().to_string();
    let recipients: Vec<String> = recipients
        .into_iter()
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty())
        .collect();

    let mut args: Vec<&str> = vec![subject.as_str(), body.as_str(), attachment_str.as_str()];
    args.extend(recipients.iter().map(|r| r.as_str()));

    match run_osascript(MAIL_DRAFT_SCRIPT, false, &args, "Mail") {
        Ok(_) => Ok("draft".to_string()),
        Err(script_error) => {
            // Plan B : Mail crée un message avec le PDF joint, le texte va au presse-papier
            let _ = copy_text_to_clipboard(&body);
            if open_target(&["-a", "Mail", attachment_str.as_str()]) {
                Ok("fallback".to_string())
            } else {
                Err(script_error)
            }
        }
    }
}

/// Ouvre Messages sur la conversation, texte pré-rempli ; le PDF est copié (⌘V)
#[tauri::command]
pub async fn open_messages(phone: String, body: String, attachment: String) -> Result<(), String> {
    ensure_macos()?;
    let attachment = existing_file(&attachment)?;
    let digits = valid_phone(&phone)?;
    copy_file_to_clipboard(&attachment.to_string_lossy())?;

    let url = format!("sms:+{}&body={}", digits, percent_encode(&body));
    if open_target(&[url.as_str()]) || open_target(&["-a", "Messages"]) {
        Ok(())
    } else {
        Err("Messages n'a pas pu s'ouvrir.".to_string())
    }
}

/// Ouvre WhatsApp (ou WhatsApp Web) sur la conversation ; le PDF est copié (⌘V)
#[tauri::command]
pub async fn open_whatsapp(phone: String, body: String, attachment: String) -> Result<String, String> {
    ensure_macos()?;
    let attachment = existing_file(&attachment)?;
    let digits = valid_phone(&phone)?;
    copy_file_to_clipboard(&attachment.to_string_lossy())?;

    let encoded = percent_encode(&body);
    let app_url = format!("whatsapp://send?phone={}&text={}", digits, encoded);
    if open_target(&[app_url.as_str()]) {
        return Ok("app".to_string());
    }
    let web_url = format!("https://wa.me/{}?text={}", digits, encoded);
    if open_target(&[web_url.as_str()]) {
        return Ok("web".to_string());
    }
    Err("WhatsApp n'a pas pu s'ouvrir.".to_string())
}

/// Montre le fichier dans le Finder (pour le glisser à la main si besoin)
#[tauri::command]
pub async fn reveal_in_finder(path: String) -> Result<(), String> {
    ensure_macos()?;
    let path = existing_file(&path)?;
    let path_str = path.to_string_lossy().to_string();
    if open_target(&["-R", path_str.as_str()]) {
        Ok(())
    } else {
        Err("Impossible d'ouvrir le Finder.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_french_numbers() {
        assert_eq!(normalize_phone("06 12 34 56 78"), "33612345678");
        assert_eq!(normalize_phone("+33 6 12 34 56 78"), "33612345678");
        assert_eq!(normalize_phone("0033612345678"), "33612345678");
        assert_eq!(normalize_phone("06.12.34.56.78"), "33612345678");
        assert_eq!(normalize_phone("+43 664 1213013"), "436641213013");
    }

    #[test]
    fn encodes_message_for_url() {
        assert_eq!(percent_encode("Bonjour M. Dürand"), "Bonjour%20M.%20D%C3%BCrand");
        assert_eq!(percent_encode("a&b=c\n"), "a%26b%3Dc%0A");
    }

    #[test]
    fn sanitizes_file_names() {
        assert_eq!(sanitize_file_name("Facture FA/2026:12.pdf"), "Facture FA-2026-12.pdf");
        assert_eq!(sanitize_file_name("  "), "document.pdf");
    }
}
