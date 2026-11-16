ALTER TABLE "chatgpt_tokens" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "chatgpt_tokens" SET "source" = 'legacy';--> statement-breakpoint
ALTER TABLE "chatgpt_tokens" FORCE ROW LEVEL SECURITY;
