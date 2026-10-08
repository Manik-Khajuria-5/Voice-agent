import { eq, schema } from "@voice-agent/db";
import { after } from "next/server";
import { db } from "@/lib/db";
import { endConversation } from "@/lib/orchestrator";
import { readTwilioRequest } from "@/lib/twilio";

const finalStatuses = new Set(["completed", "busy", "failed", "no-answer", "canceled"]);

export async function POST(request: Request) {
  const params = await readTwilioRequest(request);
  if (!params) return new Response("forbidden", { status: 403 });

  const status = params.CallStatus ?? "";
  const callSid = params.CallSid;
  if (callSid && finalStatuses.has(status)) {
    const [conversation] = await db
      .select({ id: schema.conversations.id })
      .from(schema.conversations)
      .where(eq(schema.conversations.twilioCallSid, callSid))
      .limit(1);
    if (conversation)
      after(() => endConversation(conversation.id, `call_${status.replace("-", "_")}`));
  }
  return new Response(null, { status: 204 });
}
