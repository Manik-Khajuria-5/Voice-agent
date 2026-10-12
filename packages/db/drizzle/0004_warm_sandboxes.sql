CREATE TABLE "warm_sandboxes" (
	"sandbox_id" text PRIMARY KEY NOT NULL,
	"template" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "warm_sandboxes_claimed_at_created_at_index" ON "warm_sandboxes" USING btree ("claimed_at","created_at");