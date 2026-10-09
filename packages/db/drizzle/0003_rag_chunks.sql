CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."chunk_kind" AS ENUM('transcript', 'summary');--> statement-breakpoint
CREATE TABLE "message_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"kind" "chunk_kind" NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"conversation_started_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "topics" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "message_chunks" ADD CONSTRAINT "message_chunks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_chunks" ADD CONSTRAINT "message_chunks_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_chunks_user_id_conversation_started_at_index" ON "message_chunks" USING btree ("user_id","conversation_started_at");--> statement-breakpoint
CREATE INDEX "message_chunks_conversation_id_index" ON "message_chunks" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "message_chunks_embedding_idx" ON "message_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "message_chunks_content_idx" ON "message_chunks" USING gin (to_tsvector('english', "content"));