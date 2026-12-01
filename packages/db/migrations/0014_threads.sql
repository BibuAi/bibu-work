ALTER TABLE "threads" ALTER COLUMN "kind" SET DEFAULT 'thread';--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "topic" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "created_by_bot" text;--> statement-breakpoint
-- Fresh start for threads: every chat of every account is deleted (asked for on 2026-12-01).
-- Bots, memory and files stay; files lose the link to their chat.
ALTER TABLE "threads" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "files" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automations" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_runs" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
update "files" set "thread_id" = null where "thread_id" is not null;--> statement-breakpoint
delete from "automations" where "kind" = 'wake';--> statement-breakpoint
delete from "workflow_runs";--> statement-breakpoint
delete from "threads";--> statement-breakpoint
ALTER TABLE "threads" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "files" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_runs" FORCE ROW LEVEL SECURITY;
