import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
import { EmailAuthForm } from "@/components/email-auth-form";
import { GoogleButton } from "@/components/google-button";
import { PhoneAuthForm } from "@/components/phone-auth-form";

export default function SignupPage() {
  return (
    <AuthCard title="Create your account" subtitle="Your conversations will be saved here.">
      <GoogleButton />
      <div className="text-center text-xs uppercase text-zinc-600">or</div>
      <PhoneAuthForm />
      <div className="text-center text-xs uppercase text-zinc-600">or</div>
      <EmailAuthForm mode="signup" />
      <p className="text-center text-sm text-zinc-400">
        Already have an account?{" "}
        <Link href="/login" className="text-zinc-100 underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
