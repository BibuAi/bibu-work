CREATE TABLE "browser_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"bot_id" text NOT NULL,
	"cookies" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vault_items" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"username" text,
	"secret" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_profiles" ADD CONSTRAINT "browser_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_items" ADD CONSTRAINT "vault_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "browser_profiles_bot_idx" ON "browser_profiles" USING btree ("user_id","bot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vault_user_name_idx" ON "vault_items" USING btree ("user_id","name");--> statement-breakpoint
alter table "browser_profiles" enable row level security;
--> statement-breakpoint
alter table "browser_profiles" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "browser_profiles" to bibu_app;
--> statement-breakpoint
create policy app_select on "browser_profiles" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "browser_profiles" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "browser_profiles" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "browser_profiles" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
alter table "vault_items" enable row level security;
--> statement-breakpoint
alter table "vault_items" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "vault_items" to bibu_app;
--> statement-breakpoint
create policy app_select on "vault_items" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "vault_items" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "vault_items" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "vault_items" for delete to bibu_app using ("user_id" = public.app_user_id());
