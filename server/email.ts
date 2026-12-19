// Transactional email through the Workers `send_email` binding (EMAIL). Never throws: a failed
// notification must not break a workflow step or an API call. Local dev simulates delivery.
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export async function sendEmail(env: Env, msg: EmailMessage): Promise<void> {
  const meta = { to: msg.to, subject: msg.subject };
  if (!env.EMAIL) {
    console.log(JSON.stringify({ event: "email.skipped", reason: "no EMAIL binding", ...meta }));
    return;
  }
  try {
    const res = await env.EMAIL.send({
      from: { email: env.EMAIL_FROM, name: "AutoBlog" },
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
    console.log(JSON.stringify({ event: "email.sent", messageId: res.messageId, ...meta }));
  } catch (err) {
    console.error(JSON.stringify({ event: "email.failed", error: err instanceof Error ? err.message : String(err), ...meta }));
  }
}
