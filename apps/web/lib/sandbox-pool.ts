import { and, eq, gt, inArray, isNull, lte, or, schema, sql } from "@voice-agent/db";
import { Sandbox } from "e2b";
import { db } from "./db";
import { sandboxIam, sandboxNetwork } from "./sandbox-network";

const pool = schema.warmSandboxes;
const idleTimeoutMs = 15 * 60 * 1000;
const maxIdle = "10 minutes";

export const sandboxTemplate = () => process.env.E2B_TEMPLATE || "voice-agent-dev";
const poolSize = () => Math.max(0, Number(process.env.WARM_POOL_SIZE || 0));

export async function claimWarmSandbox(): Promise<Sandbox | null> {
  if (poolSize() === 0) return null;
  const claimed = await db.execute<{ sandbox_id: string }>(sql`
    update ${pool} set claimed_at = now()
    where ${pool.sandboxId} = (
      select ${pool.sandboxId} from ${pool}
      where ${pool.claimedAt} is null
        and ${pool.template} = ${sandboxTemplate()}
        and ${pool.createdAt} > now() - ${maxIdle}::interval
      order by ${pool.createdAt}
      limit 1
      for update skip locked
    )
    returning ${pool.sandboxId}`);
  const sandboxId = claimed.rows[0]?.sandbox_id;
  if (!sandboxId) return null;
  try {
    return await Sandbox.connect(sandboxId);
  } catch (error) {
    console.error(`warm sandbox ${sandboxId} was not reachable:`, error);
    return null;
  }
}

async function killQuietly(sandboxId: string) {
  await Sandbox.kill(sandboxId).catch(() => {});
}

export async function refillPool() {
  const size = poolSize();
  const stale = await db
    .delete(pool)
    .where(and(isNull(pool.claimedAt), lte(pool.createdAt, sql`now() - ${maxIdle}::interval`)))
    .returning({ sandboxId: pool.sandboxId });
  await Promise.all(stale.map(({ sandboxId }) => killQuietly(sandboxId)));
  await db.delete(pool).where(lte(pool.claimedAt, sql`now() - interval '1 hour'`));

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pool)
    .where(and(isNull(pool.claimedAt), eq(pool.template, sandboxTemplate())));
  const missing = size - Number(row?.count ?? 0);
  if (missing <= 0) return 0;

  const created = await Promise.allSettled(
    Array.from({ length: missing }, async () => {
      const sandbox = await Sandbox.create(sandboxTemplate(), {
        timeoutMs: idleTimeoutMs,
        metadata: { pool: "warm" },
        network: sandboxNetwork(),
        iam: sandboxIam(),
      });
      await db.insert(pool).values({ sandboxId: sandbox.sandboxId, template: sandboxTemplate() });
    }),
  );
  return created.filter((result) => result.status === "fulfilled").length;
}

export async function protectedPoolSandboxIds(ids: string[]) {
  if (ids.length === 0) return new Set<string>();
  const rows = await db
    .select({ sandboxId: pool.sandboxId })
    .from(pool)
    .where(
      and(
        inArray(pool.sandboxId, ids),
        or(
          and(isNull(pool.claimedAt), gt(pool.createdAt, sql`now() - ${maxIdle}::interval`)),
          gt(pool.claimedAt, sql`now() - interval '2 minutes'`),
        ),
      ),
    );
  return new Set(rows.map((row) => row.sandboxId));
}
