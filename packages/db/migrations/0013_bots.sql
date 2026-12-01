ALTER TABLE "jobs" ADD COLUMN "bot_id" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "reply_to" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "bot_id" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "label" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "color" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "eyes" text DEFAULT 'square' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "sort_order" double precision;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "permission_mode" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "provider" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "kind" text DEFAULT 'chat' NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "bot_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "turn_queue" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Projects become Bots: colors in turn, every user gets the main Bot "Bibu", chats without a Bot go to it.
ALTER TABLE "user" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "threads" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
update "projects" p set "color" = (array['blue','lila','mint','coral','sun'])[1 + (r.n % 5)]
  from (select "id", (row_number() over (partition by "user_id" order by "created_at")) - 1 as n from "projects") r where r."id" = p."id";
--> statement-breakpoint
insert into "projects" ("id", "user_id", "name", "label", "color", "eyes", "is_primary", "instructions")
  select gen_random_uuid()::text, u."id", 'Bibu', 'Haupt-Bot', 'ink', 'square', true, '' from "user" u
  where not exists (select 1 from "projects" p where p."user_id" = u."id" and p."is_primary");
--> statement-breakpoint
update "threads" t set "project_id" = p."id" from "projects" p where t."project_id" is null and p."user_id" = t."user_id" and p."is_primary";
--> statement-breakpoint
update "threads" set "bot_ids" = jsonb_build_array("project_id") where "project_id" is not null;
--> statement-breakpoint
ALTER TABLE "user" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "threads" FORCE ROW LEVEL SECURITY;
