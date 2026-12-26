import { invitationEmail } from "./emailTemplates.js";

// Reserve quota before the request: a timeout can still mean Resend accepted the email.
export function transactionalMail(pool, env) {
  const key = env.RESEND_API_KEY?.trim();
  const from = env.MAIL_FROM?.trim();
  if (!key || !from) return null;
  return async (to, { subject, text, html }, invitation = false) => {
    const { rowCount } = await pool.query(
      `INSERT INTO mail_budget AS b
       SELECT date_trunc('month',d)::date, d, 1, 1
       FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS d) t
       ON CONFLICT (month_start) DO UPDATE SET
         sent_day=excluded.sent_day,
         daily=CASE WHEN b.sent_day=excluded.sent_day THEN b.daily+1 ELSE 1 END,
         monthly=b.monthly+1
       WHERE (b.sent_day<>excluded.sent_day OR b.daily<$1) AND b.monthly<$2`,
      invitation ? [50, 1500] : [90, 2700],
    );
    if (!rowCount) throw Error("Mail budget exhausted");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.id) {
      // Never log the response body, recipient or verification code.
      console.warn(`Resend did not confirm delivery request (HTTP ${response.status}).`);
      throw Error("Email unavailable");
    }
  };
}

export async function notifyInvitation(pool, send, origin, id) {
  try {
    const { rows } = await pool.query(
      `SELECT i.address FROM project_invitations i
       JOIN "user" u ON u.id=i.recipient AND u."emailVerified" AND lower(u.email)=i.address
       JOIN projects p ON i.project=p.id AND i.generation=p.generation
       WHERE i.id=$1 AND i.expires_at>now() AND p.state='active'`,
      [id],
    );
    if (rows.length) await send(rows[0].address, invitationEmail(origin), true);
  } catch {
    console.warn("Invitation email unavailable. Check Resend and email limits.");
  }
}
