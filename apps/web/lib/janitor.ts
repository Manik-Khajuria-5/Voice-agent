import { and, inArray, lt, or, schema, sql } from "@voice-agent/db";
import { Sandbox } from "e2b";
import { db } from "./db";
import { endConversation, isLocalAgent, killSandbox } from "./orchestrator";
import { protectedPoolSandboxIds, refillPool } from "./sandbox-pool";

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

type ListedSandbox = { sandboxId: string; conversationId: string | undefined; pooled: boolean };

async function listAgentSandboxes() {
  const sandboxes: ListedSandbox[] = [];
  const paginator = Sandbox.list();
  while (paginator.hasNext) {
    for (const info of await paginator.nextItems()) {
      const conversationId = info.metadata.conversationId;
      const pooled = info.metadata.pool === "warm";
      if (conversationId || pooled)
        sandboxes.push({ sandboxId: info.sandboxId, conversationId, pooled });
    }
  }
  return sandboxes;
}

async function killOrphanSandboxes() {
  const sandboxes = await listAgentSandboxes();
  if (sandboxes.length === 0) return 0;
  const conversationIds = sandboxes.flatMap((sandbox) => sandbox.conversationId ?? []);
  const sandboxIds = sandboxes.map((sandbox) => sandbox.sandboxId);
  const live = await db
    .select({ id: schema.conversations.id, sandboxId: schema.conversations.sandboxId })
    .from(schema.conversations)
    .where(
      and(
        inArray(schema.conversations.status, [...liveStatuses]),
        or(
          conversationIds.length > 0
            ? inArray(schema.conversations.id, conversationIds)
            : undefined,
          inArray(schema.conversations.sandboxId, sandboxIds),
        ),
      ),
    );
  const liveConversations = new Set(live.map((row) => row.id));
  const liveSandboxes = new Set(live.map((row) => row.sandboxId));
  const pooled = await protectedPoolSandboxIds(
    sandboxes.filter((sandbox) => sandbox.pooled).map((sandbox) => sandbox.sandboxId),
  );
  const orphans = sandboxes.filter((sandbox) =>
    sandbox.conversationId
      ? !liveConversations.has(sandbox.conversationId)
      : !pooled.has(sandbox.sandboxId) && !liveSandboxes.has(sandbox.sandboxId),
  );
  for (const { sandboxId } of orphans) await killSandbox(sandboxId);
  return orphans.length;
}

export async function runJanitor() {
  const endedConversations = await endStaleConversations();
  if (isLocalAgent()) return { endedConversations, killedSandboxes: 0, warmedSandboxes: 0 };
  const killedSandboxes = await killOrphanSandboxes();
  const warmedSandboxes = await refillPool();
  return { endedConversations, killedSandboxes, warmedSandboxes };
}
