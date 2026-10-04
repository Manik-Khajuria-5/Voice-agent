import { schema } from "@voice-agent/db";
import { and, inArray, lt, sql } from "drizzle-orm";
import { Sandbox } from "e2b";
import { db } from "./db";
import { endConversation, isLocalAgent, killSandbox } from "./orchestrator";

const heartbeatTimeout = "2 minutes";
const liveStatuses = ["starting", "active"] as const;

async function endStaleConversations() {
  const stale = await db
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(
      and(
        inArray(schema.conversations.status, [...liveStatuses]),
        lt(
          sql`coalesce(${schema.conversations.lastHeartbeatAt}, ${schema.conversations.startedAt})`,
          sql`now() - ${heartbeatTimeout}::interval`,
        ),
      ),
    );
  for (const { id } of stale) await endConversation(id, "heartbeat_timeout");
  return stale.length;
}

async function listAgentSandboxes() {
  const sandboxes: { sandboxId: string; conversationId: string }[] = [];
  const paginator = Sandbox.list();
  while (paginator.hasNext) {
    for (const info of await paginator.nextItems()) {
      const conversationId = info.metadata.conversationId;
      if (conversationId) sandboxes.push({ sandboxId: info.sandboxId, conversationId });
    }
  }
  return sandboxes;
}

async function killOrphanSandboxes() {
  const sandboxes = await listAgentSandboxes();
  if (sandboxes.length === 0) return 0;
  const live = await db
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(
      and(
        inArray(
          schema.conversations.id,
          sandboxes.map((sandbox) => sandbox.conversationId),
        ),
        inArray(schema.conversations.status, [...liveStatuses]),
      ),
    );
  const liveIds = new Set(live.map((conversation) => conversation.id));
  const orphans = sandboxes.filter((sandbox) => !liveIds.has(sandbox.conversationId));
  for (const { sandboxId } of orphans) await killSandbox(sandboxId);
  return orphans.length;
}

export async function runJanitor() {
  const endedConversations = await endStaleConversations();
  const killedSandboxes = isLocalAgent() ? 0 : await killOrphanSandboxes();
  return { endedConversations, killedSandboxes };
}
