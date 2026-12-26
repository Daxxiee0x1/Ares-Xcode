// Use inline styles and presentation tables so the emails work without app CSS or JavaScript.
function layout(origin, heading, description, content, notice) {
  return `<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" bgcolor="#191922"
    style="max-width:640px;margin:auto;background:#191922;border-radius:20px;color:#faf9ff;font-family:Arial,Helvetica,sans-serif">
    <tr><td align="center">
      <img src="${origin}/ares-mail.jpg" alt="Ares Xcode" width="640"
        style="display:block;width:100%;max-width:640px;height:auto;border:0;border-radius:20px 20px 0 0;color:white;font-size:26px;font-weight:bold">
    </td></tr>
    <tr><td align="center" style="padding:16px 5% 30px">
      <h1 style="margin:0 0 12px;font-size:27px;letter-spacing:-0.8px;line-height:34px;color:#faf9ff">${heading}</h1>
      <p style="max-width:375px;margin:0 auto;font-size:15px;line-height:23px;color:#b6b6c8">${description}</p>
      ${content}
    </td></tr>
    <tr><td style="border-top:1px solid #33333f;padding:22px 7%">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
        <td width="37" valign="middle"><img src="${origin}/icons/mail-shield.png" width="23" height="23" alt=""></td>
        <td style="font-size:13px;line-height:21px;color:#b6b6c8">${notice}</td>
      </tr></table>
    </td></tr>
  </table>`;
}

export function otpEmail(origin, otp) {
  if (!/^[0-9]{6}$/.test(otp)) throw Error("Invalid sign-in code format");
  const digits = Array.from(otp, (digit) =>
    `<span style="display:inline-block;vertical-align:middle;width:14%;margin:0 1%;background:#302943;border:1px solid #56496f;border-radius:11px;box-sizing:border-box;color:#d6c3ff;font:bold 30px/60px 'Courier New',monospace;text-align:center">${digit}</span>`
  ).join("");
  const notice = "Jangan bagikan kode ini kepada siapa pun. Jika Anda tidak meminta kode masuk, abaikan email ini.";
  return {
    subject: "Ares Xcode: Kode masuk / Sign-in code",
    text: `Kode masuk / Sign-in code: ${otp}\nBerlaku selama 5 menit / Valid for 5 minutes.\n\n${notice}`,
    html: layout(
      origin,
      "Kode masuk Anda",
      "Masukkan kode berikut di Ares Xcode untuk masuk ke akun Anda.",
      `<div dir="ltr" style="margin:26px auto 16px;max-width:410px;white-space:nowrap;user-select:all">${digits}</div>
       <p style="margin:0;color:#b6b6c8;font-size:13px;line-height:22px">
         <img src="${origin}/icons/mail-clock.png" width="15" height="15" alt="" style="vertical-align:middle">&nbsp; Berlaku selama 5 menit
       </p>`,
      notice,
    ),
  };
}

export function invitationEmail(origin) {
  const dashboard = `${origin}/dashboard#invitations`;
  const notice = "Tidak mengenali undangan ini? Anda bisa mengabaikan email ini. Akses hanya diberikan setelah Anda menerima undangan.";
  return {
    subject: "Ares Xcode: Undangan proyek / Project invitation",
    text: `Masuk untuk meninjau undangan. / Sign in to review your invitation.\n${dashboard}\n\n${notice}`,
    html: layout(
      origin,
      "Undangan proyek",
      "Anda diundang untuk berkolaborasi dalam sebuah proyek di Ares Xcode.",
      `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:26px auto 20px">
        <tr><td align="center" bgcolor="#7950dc" style="background:#7950dc;border:1px solid #aa84ff;border-radius:11px">
          <a href="${dashboard}" style="display:inline-block;padding:14px 20px;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none">
            <img src="${origin}/icons/mail-folder.png" width="17" height="17" alt="" style="vertical-align:middle">&nbsp; Tinjau undangan &nbsp;&rarr;
          </a>
        </td></tr>
       </table>
       <p style="margin:0;color:#b6b6c8;font-size:14px;line-height:22px">Masuk dengan alamat email penerima undangan ini.</p>`,
      notice,
    ),
  };
}
