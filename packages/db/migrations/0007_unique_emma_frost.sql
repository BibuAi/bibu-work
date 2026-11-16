ALTER TABLE "chatgpt_tokens" ADD COLUMN "source" text DEFAULT 'device' NOT NULL;--> statement-breakpoint
UPDATE "chatgpt_tokens" SET "source" = 'legacy';