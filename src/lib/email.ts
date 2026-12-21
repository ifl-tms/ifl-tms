import "server-only";

/**
 * Outgoing email through Resend (https://resend.com), which works from Cloudflare Workers over HTTPS.
 * Needs RESEND_API_KEY and EMAIL_FROM (an address on a domain verified in Resend, e.g. "I Freight Logistics <billing@your-domain>").
 * Replies go to EMAIL_REPLY_TO (defaults to the company email). Nothing is sent until both are set.
 */
export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export type Attachment = { filename: string; content: Uint8Array };
export type SendResult = { ok: true; id: string } | { ok: false; error: string };

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function sendEmail(msg: { to: string[]; subject: string; text: string; html: string; attachments?: Attachment[]; replyTo?: string | null; idempotencyKey?: string }): Promise<SendResult> {
  if (!emailConfigured()) return { ok: false, error: "Email isn't connected. Add RESEND_API_KEY and EMAIL_FROM in the hosting settings." };
  const size = (msg.attachments ?? []).reduce((a, x) => a + x.content.length, 0);
  if (size > 30 * 1024 * 1024) return { ok: false, error: "Attachments are larger than 30 MB." };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json",
        ...(msg.idempotencyKey ? { "Idempotency-Key": msg.idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html,
        reply_to: msg.replyTo || process.env.EMAIL_REPLY_TO || undefined,
        attachments: (msg.attachments ?? []).map((a) => ({ filename: a.filename, content: b64(a.content) })),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok || !body.id) return { ok: false, error: `Email service refused the message (${res.status}${body.message ? `: ${body.message}` : ""}).` };
    return { ok: true, id: body.id };
  } catch (e) {
    return { ok: false, error: `Couldn't reach the email service: ${e instanceof Error ? e.message : "network error"}` };
  }
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
