CREATE TABLE "api_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"scope" text DEFAULT 'api' NOT NULL,
	"token_hash" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "quiet_cleanup" jsonb;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_tokens_hash_idx" ON "api_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "api_tokens_user_idx" ON "api_tokens" USING btree ("user_id");--> statement-breakpoint
alter table "api_tokens" enable row level security;
--> statement-breakpoint
alter table "api_tokens" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "api_tokens" to bibu_app;
--> statement-breakpoint
create policy app_select on "api_tokens" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "api_tokens" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "api_tokens" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "api_tokens" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, update on "api_tokens" to bibu_system;
--> statement-breakpoint
create policy sys_select on "api_tokens" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "api_tokens" for update to bibu_system using (true) with check (true);
