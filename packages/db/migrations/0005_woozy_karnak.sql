ALTER TABLE "projects" ADD COLUMN "private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "runner_id" text;--> statement-breakpoint
ALTER TABLE "runners" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "runners" ADD COLUMN "managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runners" ADD COLUMN "blocked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runners" ADD COLUMN "reported_labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "runners" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "runner_labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "parent_thread_id" text;--> statement-breakpoint
REVOKE ALL ON "runners" FROM bibu_app;