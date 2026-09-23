import { createDb, schema } from "@voice-agent/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber } from "better-auth/plugins";
import { sendEmail } from "./email";
import { sendSms } from "./sms";

const db = createDb(process.env.DATABASE_URL ?? "");

function googleProvider() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return {};
  return { google: { clientId, clientSecret, prompt: "select_account" as const } };
}

export const auth = betterAuth({
  appName: "Voice Agent",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Reset your Voice Agent password",
        text: `Reset your password: ${url}`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        subject: "Verify your Voice Agent email",
        text: `Confirm your email address: ${url}`,
      });
    },
  },
  socialProviders: googleProvider(),
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
    },
  },
  plugins: [
    phoneNumber({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 5,
      phoneNumberValidator: (value) => /^\+[1-9]\d{7,14}$/.test(value),
      sendOTP: ({ phoneNumber: to, code }) =>
        sendSms(to, `Your Voice Agent code is ${code}. It expires in 5 minutes.`),
      signUpOnVerification: {
        getTempEmail: (value) => `${value.slice(1)}@phone.voice-agent.invalid`,
        getTempName: (value) => value,
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
