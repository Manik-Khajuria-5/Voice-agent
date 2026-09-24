import { createDb } from "@voice-agent/db";

export const db = createDb(process.env.DATABASE_URL ?? "");
