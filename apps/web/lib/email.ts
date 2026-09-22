import { Resend } from "resend";

type Email = { to: string; subject: string; text: string };

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

export async function sendEmail({ to, subject, text }: Email) {
  if (!resend) {
    console.info(`[email] to=${to} subject="${subject}"\n${text}`);
    return;
  }
  const { error } = await resend.emails.send({
    from: process.env.EMAIL_FROM ?? "Voice Agent <onboarding@resend.dev>",
    to,
    subject,
    text,
  });
  if (error) throw new Error(`Failed to send email: ${error.message}`);
}
