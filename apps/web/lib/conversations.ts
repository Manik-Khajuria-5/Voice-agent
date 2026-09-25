import { schema } from "@voice-agent/db";
import { signAgentToken } from "@voice-agent/shared";
import { db } from "./db";
import { agentTokenSecret } from "./internal-auth";

type Channel = (typeof schema.conversationChannel.enumValues)[number];

export async function startConversation(userId: string, channel: Channel) {
  const [conversation] = await db
    .insert(schema.conversations)
    .values({ userId, channel })
    .returning({ id: schema.conversations.id });
  if (!conversation) throw new Error("Failed to create conversation");

  const token = await signAgentToken(
    { conversationId: conversation.id, userId },
    agentTokenSecret(),
  );
  const agentUrl = process.env.AGENT_WS_URL ?? "ws://localhost:8080";
  const wsUrl = `${agentUrl}/web?token=${encodeURIComponent(token)}`;
  return { conversationId: conversation.id, token, wsUrl };
}
