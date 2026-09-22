"use client";

import { type FormEvent, useState } from "react";
import { AuthCard, inputClass, primaryButtonClass } from "@/components/auth-card";
import { authClient } from "@/lib/auth-client";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setPending(true);
    await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    setSent(true);
  }

  return (
    <AuthCard title="Reset password" subtitle="We will email you a link to set a new password.">
      {sent ? (
        <p className="text-sm text-zinc-300">
          If that email has an account, a reset link is on its way.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <input name="email" type="email" placeholder="Email" required className={inputClass} />
          <button type="submit" disabled={pending} className={primaryButtonClass}>
            Send reset link
          </button>
        </form>
      )}
    </AuthCard>
  );
}
