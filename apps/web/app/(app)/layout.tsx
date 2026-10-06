import Link from "next/link";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { requireSession } from "@/lib/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireSession();
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <nav className="flex items-center gap-5 text-sm">
          <Link href="/" className="font-medium">
            Voice Agent
          </Link>
          <Link href="/history" className="text-zinc-400 hover:text-zinc-200">
            History
          </Link>
          <Link href="/settings" className="text-zinc-400 hover:text-zinc-200">
            Settings
          </Link>
        </nav>
        <div className="flex items-center gap-4">
          <span className="text-sm text-zinc-400">{user.email}</span>
          <SignOutButton />
        </div>
      </header>
      {children}
    </div>
  );
}
