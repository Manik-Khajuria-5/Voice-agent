import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { startConversation } from "@/lib/conversations";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = await startConversation(session.user.id, "web");
  return NextResponse.json(started, { status: 201 });
}
