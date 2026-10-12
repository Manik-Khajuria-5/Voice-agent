import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const conversationChannel = pgEnum("conversation_channel", ["web", "phone_in", "phone_out"]);

export const conversationStatus = pgEnum("conversation_status", [
  "starting",
  "active",
  "ended",
  "failed",
]);

export const messageRole = pgEnum("message_role", ["user", "assistant", "system"]);

export const usageKind = pgEnum("usage_kind", ["stt", "llm", "tts", "twilio", "e2b"]);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    channel: conversationChannel().notNull(),
    status: conversationStatus().notNull().default("starting"),
    sandboxId: text(),
    twilioCallSid: text().unique(),
    title: text(),
    summary: text(),
    topics: text().array().notNull().default(sql`'{}'::text[]`),
    endReason: text(),
    durationSec: integer(),
    lastHeartbeatAt: timestamp({ withTimezone: true }),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index().on(table.userId, table.startedAt), index().on(table.status)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    role: messageRole().notNull(),
    content: text().notNull(),
    interrupted: boolean().notNull().default(false),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (table) => [uniqueIndex().on(table.conversationId, table.seq)],
);

export const memories = pgTable(
  "memories",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fact: text().notNull(),
    sourceConversationId: uuid().references(() => conversations.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index().on(table.userId)],
);

export const usageEvents = pgTable(
  "usage_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    kind: usageKind().notNull(),
    quantity: numeric({ precision: 14, scale: 4 }).notNull(),
    unit: text().notNull(),
    costUsd: numeric({ precision: 12, scale: 6 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.conversationId)],
);

export const chunkKind = pgEnum("chunk_kind", ["transcript", "summary"]);

export const embeddingDimensions = 1024;

export const messageChunks = pgTable(
  "message_chunks",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    kind: chunkKind().notNull(),
    content: text().notNull(),
    embedding: vector({ dimensions: embeddingDimensions }).notNull(),
    conversationStartedAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.userId, table.conversationStartedAt),
    index().on(table.conversationId),
    index("message_chunks_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
    index("message_chunks_content_idx").using("gin", sql`to_tsvector('english', ${table.content})`),
  ],
);

export const warmSandboxes = pgTable(
  "warm_sandboxes",
  {
    sandboxId: text().primaryKey(),
    template: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    claimedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index().on(table.claimedAt, table.createdAt)],
);
