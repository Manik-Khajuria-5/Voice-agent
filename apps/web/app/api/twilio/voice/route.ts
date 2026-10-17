import { and, eq, schema } from "@voice-agent/db";
import { db } from "@/lib/db";
import { ConversationLimitError, limitMessage } from "@/lib/limits";
import { startConversation } from "@/lib/orchestrator";
import { issueTicket } from "@/lib/tickets";
import { readTwilioRequest, sayTwiml, streamTwiml, twimlResponse } from "@/lib/twilio";

export async function POST(request: Request) {
  const params = await readTwilioRequest(request);
  if (!params) return new Response("forbidden", { status: 403 });

  const from = params.From ?? "";
  const [caller] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(and(eq(schema.user.phoneNumber, from), eq(schema.user.phoneNumberVerified, true)))
    .limit(1);
  if (!caller) {
    return twimlResponse(
      sayTwiml(
        "This number is not linked to an account. Sign up on the website and verify it first.",
      ),
    );
  }

  try {
    const started = await startConversation(caller.id, "phone_in", {
      twilioCallSid: params.CallSid,
    });
    const ticket = await issueTicket(started.conversationId, caller.id, "phone");
    return twimlResponse(streamTwiml(started.streamUrl, ticket));
  } catch (error) {
    if (error instanceof ConversationLimitError) {
      return twimlResponse(sayTwiml(limitMessage[error.reason]));
    }
    console.error("failed to start phone conversation:", error);
    return twimlResponse(
      sayTwiml("Sorry, the assistant is not available right now. Please try again later."),
    );
  }
}
