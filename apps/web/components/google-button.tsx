"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { secondaryButtonClass } from "./auth-card";

export function GoogleButton() {
  const [pending, setPending] = useState(false);

  async function signInWithGoogle() {
    setPending(true);
    await authClient.signIn.social({ provider: "google", callbackURL: "/" });
    setPending(false);
  }

  return (
    <button
      type="button"
      onClick={signInWithGoogle}
      disabled={pending}
      className={secondaryButtonClass}
    >
      Continue with Google
    </button>
  );
}
