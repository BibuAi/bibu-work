ALTER TABLE "threads" ALTER COLUMN "kind" SET DEFAULT 'chat';--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "screen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "network_mode" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "preview" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Threads are chats again, quick chats go away.
ALTER TABLE "threads" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
delete from "threads" where "kind" = 'quick';--> statement-breakpoint
update "threads" set "kind" = 'chat' where "kind" = 'thread';--> statement-breakpoint
ALTER TABLE "threads" FORCE ROW LEVEL SECURITY;
