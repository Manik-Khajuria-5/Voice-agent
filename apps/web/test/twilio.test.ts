import { afterEach, describe, expect, it } from "vitest";
import { readTwilioRequest, streamTwiml, twilioSignature } from "../lib/twilio";

const env = { ...process.env };

afterEach(() => {
  process.env = { ...env };
});

function signedRequest(params: Record<string, string>, signature?: string) {
  process.env.TWILIO_AUTH_TOKEN = "secret-token";
  process.env.TWILIO_WEBHOOK_BASE_URL = "https://voice.example.com";
  const url = "https://voice.example.com/api/twilio/voice";
  return new Request("http://localhost:3000/api/twilio/voice", {
    method: "POST",
    body: new URLSearchParams(params),
    headers: { "x-twilio-signature": signature ?? twilioSignature("secret-token", url, params) },
  });
}

describe("Twilio webhooks", () => {
  it("accepts a request signed for the public URL", async () => {
    const params = { CallSid: "CA1", From: "+15551234567", To: "+15557654321" };
    expect(await readTwilioRequest(signedRequest(params))).toEqual(params);
  });

  it("rejects a request with a wrong signature", async () => {
    const params = { CallSid: "CA1", From: "+15551234567" };
    expect(await readTwilioRequest(signedRequest(params, "bogus"))).toBeNull();
  });

  it("passes an escaped ticket as a stream parameter", () => {
    const twiml = streamTwiml("wss://agent.example.com/twilio", 'a"b<c');
    expect(twiml).toContain('<Parameter name="ticket" value="a&quot;b&lt;c"/>');
  });
});
