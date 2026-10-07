"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { inputClass, secondaryButtonClass } from "./auth-card";

export function PhoneLinkForm({ current }: { current: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(current === null);
  const [phone, setPhone] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await authClient.phoneNumber.sendOtp({ phoneNumber: phone });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Could not send code");
      return;
    }
    setCodeSent(true);
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code"));
    setPending(true);
    setError(null);
    const result = await authClient.phoneNumber.verify({
      phoneNumber: phone,
      code,
      updatePhoneNumber: true,
    });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Invalid code");
      return;
    }
    setCodeSent(false);
    setEditing(false);
    router.refresh();
  }

  if (!editing && current) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-zinc-900 px-4 py-3">
        <span className="text-sm">{current}</span>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-xs text-zinc-400 hover:text-zinc-200"
        >
          Change
        </button>
      </div>
    );
  }

  if (!codeSent) {
    return (
      <form onSubmit={sendCode} className="max-w-sm space-y-3">
        <input
          type="tel"
          placeholder="+91 98765 43210"
          value={phone}
          onChange={(event) => setPhone(event.target.value.replace(/[^\d+]/g, ""))}
          required
          className={inputClass}
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          Text me a code
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={verifyCode} className="max-w-sm space-y-3">
      <p className="text-sm text-zinc-400">Enter the 6-digit code sent to {phone}.</p>
      <input
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        placeholder="123456"
        required
        className={inputClass}
      />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        Verify number
      </button>
      <button
        type="button"
        onClick={() => setCodeSent(false)}
        className="w-full text-xs text-zinc-400 underline"
      >
        Use a different number
      </button>
    </form>
  );
}
