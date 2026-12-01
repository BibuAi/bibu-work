ALTER TABLE "inbox" ADD COLUMN "queued" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "busy_mode" text DEFAULT 'steer' NOT NULL;