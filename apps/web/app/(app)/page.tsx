import { CallMeButton } from "@/components/call-me-button";
import { TalkPanel } from "@/components/talk-panel";
import { requireSession } from "@/lib/session";

export default async function HomePage() {
  const { user } = await requireSession();
  const phone = user.phoneNumberVerified ? user.phoneNumber : null;
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center gap-10 px-6 py-16 text-center">
      <div className="space-y-2">
        <h1 className="text-4xl font-semibold tracking-tight">Voice Agent</h1>
        <p className="text-zinc-400">
          Talk to an assistant that remembers you, in the browser or over the phone.
        </p>
      </div>
      <TalkPanel />
      {phone && <CallMeButton phoneNumber={phone} />}
    </main>
  );
}
