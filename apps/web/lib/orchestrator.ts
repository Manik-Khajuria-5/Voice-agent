import { and, eq, inArray, schema, sql } from "@voice-agent/db";
import { signAgentToken } from "@voice-agent/shared";
import { Sandbox } from "e2b";
import { after } from "next/server";
import { db } from "./db";
import { agentTokenSecret } from "./internal-auth";
import { emitConversationEnded } from "./jobs/client";
import { assertCanStart } from "./limits";
import {
  agentBackendUrl,
  anthropicSecretName,
  injectedKeyPlaceholder,
  sandboxNetwork,
  systemCaBundle,
} from "./sandbox-network";
import { claimWarmSandbox, refillPool, sandboxTemplate } from "./sandbox-pool";
import { allowedOrigins, ticketVerifyJwk } from "./tickets";
import { platformUsageRows, recordUsage } from "./usage";

type Channel = (typeof schema.conversationChannel.enumValues)[number];

const agentPort = 8080;
const agentPath = "/app/agent.mjs";
const sandboxTimeoutMs = 30 * 60 * 1000;
const healthTimeoutMs = 20_000;
const forwardedEnv = [
  "ANTHROPIC_API_KEY",
  "AGENT_MODEL",
  "DEEPGRAM_API_KEY",
  "DEEPGRAM_MODEL",
  "CARTESIA_API_KEY",
  "CARTESIA_VOICE_ID",
  "CARTESIA_MODEL",
] as const;

export const isLocalAgent = () => process.env.AGENT_MODE === "local";

function sandboxEnvs(conversationId: string, userId: string, token: string) {
  const envs: Record<string, string> = {
    PORT: String(agentPort),
    AGENT_SESSION_TOKEN: token,
    CONVERSATION_ID: conversationId,
    USER_ID: userId,
    TICKET_VERIFY_KEY: ticketVerifyJwk(),
    ALLOWED_ORIGINS: allowedOrigins(),
    BACKEND_URL: agentBackendUrl(),
  };
  for (const name of forwardedEnv) {
    const value = process.env[name];
    if (value) envs[name] = value;
  }
  if (anthropicSecretName()) {
    envs.ANTHROPIC_API_KEY = injectedKeyPlaceholder;
    envs.NODE_EXTRA_CA_CERTS = systemCaBundle;
  }
  return envs;
}

async function waitForHealth(url: string) {
  const deadline = Date.now() + healthTimeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Agent did not become healthy at ${url}`);
}

async function launchSandbox(conversationId: string, userId: string, token: string) {
  const warm = await claimWarmSandbox();
  const sandbox =
    warm ??
    (await Sandbox.create(sandboxTemplate(), {
      timeoutMs: sandboxTimeoutMs,
      metadata: { conversationId, userId },
      network: sandboxNetwork(),
    }));
  try {
    if (warm) await warm.setTimeout(sandboxTimeoutMs);
    await sandbox.commands.run(`node ${agentPath}`, {
      background: true,
      envs: sandboxEnvs(conversationId, userId, token),
    });
    const host = sandbox.getHost(agentPort);
    await waitForHealth(`https://${host}/health`);
    return { agentUrl: `wss://${host}`, sandboxId: sandbox.sandboxId };
  } catch (error) {
    await sandbox.kill().catch(() => {});
    throw error;
  } finally {
    if (warm)
      after(() => refillPool().catch((cause) => console.error("pool refill failed:", cause)));
  }
}

export async function startConversation(
  userId: string,
  channel: Channel,
  details: { twilioCallSid?: string } = {},
) {
  await assertCanStart(userId);
  const [conversation] = await db
    .insert(schema.conversations)
    .values({ userId, channel, twilioCallSid: details.twilioCallSid })
    .returning({ id: schema.conversations.id });
  if (!conversation) throw new Error("Failed to create conversation");
  const conversationId = conversation.id;
  const token = await signAgentToken({ conversationId, userId }, agentTokenSecret());

  try {
    const { agentUrl, sandboxId } = isLocalAgent()
      ? { agentUrl: process.env.AGENT_WS_URL ?? "ws://localhost:8080", sandboxId: null }
      : await launchSandbox(conversationId, userId, token);
    await db
      .update(schema.conversations)
      .set({ status: "active", sandboxId, lastHeartbeatAt: new Date() })
      .where(eq(schema.conversations.id, conversationId));
    return { conversationId, wsUrl: `${agentUrl}/web`, streamUrl: `${agentUrl}/twilio` };
  } catch (error) {
    await db
      .update(schema.conversations)
      .set({ status: "failed", endReason: "sandbox_failed", endedAt: new Date() })
      .where(eq(schema.conversations.id, conversationId));
    throw error;
  }
}

export async function killSandbox(sandboxId: string) {
  try {
    await Sandbox.kill(sandboxId);
  } catch (error) {
    console.error(`failed to kill sandbox ${sandboxId}:`, error);
  }
}

export async function endConversation(conversationId: string, reason: string) {
  const [conversation] = await db
    .select({ sandboxId: schema.conversations.sandboxId })
    .from(schema.conversations)
    .where(eq(schema.conversations.id, conversationId))
    .limit(1);
  if (!conversation) return;

  const ended = await db
    .update(schema.conversations)
    .set({
      status: "ended",
      endReason: reason,
      endedAt: new Date(),
      durationSec: sql`extract(epoch from now() - ${schema.conversations.startedAt})::int`,
    })
    .where(
      and(
        eq(schema.conversations.id, conversationId),
        inArray(schema.conversations.status, ["starting", "active"]),
      ),
    )
    .returning({
      durationSec: schema.conversations.durationSec,
      channel: schema.conversations.channel,
      sandboxId: schema.conversations.sandboxId,
    });

  if (conversation.sandboxId) await killSandbox(conversation.sandboxId);
  const [call] = ended;
  if (!call) return;
  await recordUsage(conversationId, platformUsageRows(call)).catch((error) =>
    console.error(`failed to record usage for ${conversationId}:`, error),
  );
  await emitConversationEnded(conversationId);
}
