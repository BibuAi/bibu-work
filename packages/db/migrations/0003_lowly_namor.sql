CREATE TABLE "approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"job_id" text,
	"tool_call_id" text NOT NULL,
	"tool" text NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ask_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"input" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"consumed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kill_switches" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"target_user_id" text,
	"reason" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_by_role" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	"released_by" text
);
--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "tool_policy" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "approved_rules" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "tool_policy" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_thread_id_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kill_switches" ADD CONSTRAINT "kill_switches_target_user_id_user_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approvals_thread_idx" ON "approvals" USING btree ("thread_id","status");--> statement-breakpoint
CREATE INDEX "approvals_expiry_idx" ON "approvals" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "kill_active_idx" ON "kill_switches" USING btree ("active","scope");--> statement-breakpoint
alter table "approvals" enable row level security;
--> statement-breakpoint
alter table "approvals" force row level security;
--> statement-breakpoint
grant select, insert, update on "approvals" to bibu_app;
--> statement-breakpoint
create policy app_select on "approvals" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "approvals" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "approvals" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, update on "approvals" to bibu_system;
--> statement-breakpoint
create policy sys_select on "approvals" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "approvals" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
grant select, insert, update on "kill_switches" to bibu_system;
--> statement-breakpoint
grant update on "threads" to bibu_system;
