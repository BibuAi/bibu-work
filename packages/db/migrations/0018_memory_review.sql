ALTER TABLE "memories" ADD COLUMN "kind" text DEFAULT 'essential' NOT NULL;--> statement-breakpoint
ALTER TABLE "memories" ADD COLUMN "used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "review_turns" integer DEFAULT 0 NOT NULL;