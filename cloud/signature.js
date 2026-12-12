// Signature des e-mails : copie exacte de la signature Gmail « Aqua Prestige » de contact@
// (HTML relevé dans un message envoyé depuis Gmail, 12/12/2026). Si elle change dans Gmail, la recopier ici.
export const SIGNATURE_HTML = '<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Georgia,&quot;Times New Roman&quot;,serif;color:rgb(15,42,61)"><tbody><tr>'
  + '<td style="padding:0px 18px 0px 0px;vertical-align:middle"><a href="https://aquaprestigesttropez.com" style="text-decoration:none" target="_blank"><img src="https://aquaprestigesttropez.com/logo.png" width="84" height="84" alt="Aqua Prestige Saint-Tropez" style="display:block;border:0px;width:84px;height:84px"></a></td>'
  + '<td style="width:1px;background:rgb(216,201,171);padding:0px;font-size:1px;line-height:1px"> </td>'
  + '<td style="padding:2px 0px 2px 18px;vertical-align:middle">'
  + '<div style="font-size:16px;line-height:20px">Aqua Prestige Saint-Tropez</div>'
  + '<div style="font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:16px;letter-spacing:2px;text-transform:uppercase;color:rgb(90,99,107);padding:2px 0px 8px">Entretien de piscines · Golfe de Saint-Tropez</div>'
  + '<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:rgb(51,65,77)"><a href="tel:+33648251859" style="color:rgb(15,42,61);text-decoration:none" target="_blank">06 48 25 18 59</a></div>'
  + '<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:rgb(51,65,77)"><a href="https://aquaprestigesttropez.com" style="color:rgb(51,65,77);text-decoration:none" target="_blank">aquaprestigesttropez.com</a>  ·  <a href="https://www.instagram.com/aquaprestigesttropez/" style="color:rgb(51,65,77);text-decoration:none" target="_blank">Instagram</a></div>'
  + '</td></tr></tbody></table>';

// Version texte, identique à celle que Gmail produit
export const SIGNATURE_TEXT = '[image: Aqua Prestige Saint-Tropez] <https://aquaprestigesttropez.com>\nAqua Prestige Saint-Tropez\nEntretien de piscines · Golfe de Saint-Tropez\n06 48 25 18 59 <+33648251859>\naquaprestigesttropez.com · Instagram\n<https://www.instagram.com/aquaprestigesttropez/>';

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Corps HTML mis en forme comme Gmail : une ligne par bloc, ligne vide = <br>, puis la signature */
export function gmailHtml(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => (l.trim() ? `<div>${esc(l)}</div>` : '<div><br></div>')).join('');
  return `<div dir="ltr">${lines}<div><br clear="all"></div><div><div dir="ltr" class="gmail_signature" data-smartmail="gmail_signature"><div dir="ltr">${SIGNATURE_HTML}</div></div></div></div>`;
}
export const gmailText = text => `${String(text || '').replace(/\r\n?/g, '\n').trimEnd()}\n\n${SIGNATURE_TEXT}`;
