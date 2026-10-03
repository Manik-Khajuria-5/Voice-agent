import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { startConversation } from "@/lib/orchestrator";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const started = await startConversation(session.user.id, "web");
    return NextResponse.json(started, { status: 201 });
  } catch (error) {
    console.error("failed to start conversation:", error);
    return NextResponse.json({ error: "agent_unavailable" }, { status: 503 });
  }
}
