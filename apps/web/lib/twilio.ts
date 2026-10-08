import { createHmac, timingSafeEqual } from "node:crypto";

export function publicUrl(path: string) {
  const base = process.env.TWILIO_WEBHOOK_BASE_URL || process.env.BETTER_AUTH_URL || "";
  return new URL(path, base).toString();
}

export function twilioSignature(authToken: string, url: string, params: Record<string, string>) {
  const payload = Object.keys(params)
    .sort()
    .reduce((text, key) => text + key + params[key], url);
  return createHmac("sha1", authToken).update(payload).digest("base64");
}

export async function readTwilioRequest(request: Request) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [key, value] of form) if (typeof value === "string") params[key] = value;
  if (!authToken) return null;
  const { pathname, search } = new URL(request.url);
  const expected = Buffer.from(twilioSignature(authToken, publicUrl(pathname + search), params));
  const given = Buffer.from(request.headers.get("x-twilio-signature") ?? "");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return params;
}

const escapeXml = (value: string) =>
  value.replace(
    /[<>&"']/g,
    (char) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char] ?? char,
  );

export function streamTwiml(streamUrl: string, token: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${escapeXml(streamUrl)}"><Parameter name="token" value="${escapeXml(token)}"/></Stream></Connect></Response>`;
}

export function sayTwiml(message: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${escapeXml(message)}</Say><Hangup/></Response>`;
}

export function twimlResponse(twiml: string) {
  return new Response(twiml, { headers: { "content-type": "text/xml" } });
}
