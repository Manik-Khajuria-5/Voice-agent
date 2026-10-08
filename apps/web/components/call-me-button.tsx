"use client";

import { useState } from "react";

const failureMessage: Record<string, string> = {
  phone_not_verified: "Verify your phone number in settings first.",
  agent_unavailable: "The assistant is not available right now.",
  call_failed: "We could not place the call. Check the number in settings.",
};

export function CallMeButton({ phoneNumber }: { phoneNumber: string }) {
  const [state, setState] = useState<"idle" | "calling" | "placed">("idle");
  const [error, setError] = useState<string | null>(null);

  async function callMe() {
    setState("calling");
    setError(null);
    const response = await fetch("/api/calls/outbound", { method: "POST" });
    if (response.ok) {
      setState("placed");
      return;
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    setError(failureMessage[body.error ?? ""] ?? "Something went wrong.");
    setState("idle");
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={callMe}
        disabled={state === "calling"}
        className="text-sm text-zinc-300 underline-offset-4 hover:underline disabled:opacity-60"
      >
        {state === "calling" ? "Calling…" : `Or call me at ${phoneNumber}`}
      </button>
      {state === "placed" && <p className="text-xs text-zinc-400">Your phone should ring now.</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
