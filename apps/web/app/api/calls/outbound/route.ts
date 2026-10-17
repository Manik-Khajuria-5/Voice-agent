import { eq, schema } from "@voice-agent/db";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ConversationLimitError, limitStatus } from "@/lib/limits";
import { endConversation, startConversation } from "@/lib/orchestrator";
import { issueTicket } from "@/lib/tickets";
import { createCall, publicUrl, streamTwiml } from "@/lib/twilio";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { phoneNumber, phoneNumberVerified } = session.user;
  if (!phoneNumber || !phoneNumberVerified) {
    return NextResponse.json({ error: "phone_not_verified" }, { status: 400 });
  }

  let started: Awaited<ReturnType<typeof startConversation>>;
  try {
    started = await startConversation(session.user.id, "phone_out");
  } catch (error) {
    if (error instanceof ConversationLimitError) {
      return NextResponse.json({ error: error.reason }, { status: limitStatus[error.reason] });
    }
    console.error("failed to start outbound conversation:", error);
    return NextResponse.json({ error: "agent_unavailable" }, { status: 503 });
  }

  try {
    const callSid = await createCall({
      to: phoneNumber,
      twiml: streamTwiml(
        started.streamUrl,
        await issueTicket(started.conversationId, session.user.id, "phone"),
      ),
      statusCallback: publicUrl("/api/twilio/status"),
    });
    await db
      .update(schema.conversations)
      .set({ twilioCallSid: callSid })
      .where(eq(schema.conversations.id, started.conversationId));
    return NextResponse.json({ conversationId: started.conversationId }, { status: 201 });
  } catch (error) {
    console.error("failed to place outbound call:", error);
    await endConversation(started.conversationId, "call_failed");
    return NextResponse.json({ error: "call_failed" }, { status: 502 });
  }
}
