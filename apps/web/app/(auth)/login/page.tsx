import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
import { EmailAuthForm } from "@/components/email-auth-form";
import { GoogleButton } from "@/components/google-button";
import { PhoneAuthForm } from "@/components/phone-auth-form";

export default function LoginPage() {
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to talk to your assistant.">
      <GoogleButton />
      <div className="text-center text-xs uppercase text-zinc-600">or</div>
      <PhoneAuthForm />
      <div className="text-center text-xs uppercase text-zinc-600">or</div>
      <EmailAuthForm mode="login" />
      <p className="text-center text-sm text-zinc-400">
        New here?{" "}
        <Link href="/signup" className="text-zinc-100 underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
