"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { inputClass, primaryButtonClass } from "./auth-card";

export function EmailAuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [checkEmail, setCheckEmail] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    setError(null);
    const result =
      mode === "signup"
        ? await authClient.signUp.email({
            email,
            password,
            name: String(form.get("name")),
            callbackURL: "/",
          })
        : await authClient.signIn.email({ email, password, callbackURL: "/" });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Something went wrong");
      return;
    }
    if (mode === "signup") {
      setCheckEmail(true);
      return;
    }
    router.push("/");
    router.refresh();
  }

  if (checkEmail) {
    return (
      <p className="rounded-md border border-zinc-800 p-4 text-sm text-zinc-300">
        Check your inbox for a link to verify your email, then you will be signed in.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {mode === "signup" && (
        <input name="name" placeholder="Name" required className={inputClass} />
      )}
      <input name="email" type="email" placeholder="Email" required className={inputClass} />
      <input
        name="password"
        type="password"
        placeholder="Password"
        minLength={8}
        required
        className={inputClass}
      />
      {error && <p className="text-sm text-red-400">{error}</p>}
      {mode === "login" && (
        <Link href="/forgot-password" className="block text-right text-xs text-zinc-400 underline">
          Forgot password?
        </Link>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {mode === "signup" ? "Create account" : "Sign in"}
      </button>
    </form>
  );
}
