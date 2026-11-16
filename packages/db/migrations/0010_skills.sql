CREATE TABLE "skills" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"source" text NOT NULL,
	"source_ref" text,
	"instructions" text NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skills_user_name_idx" ON "skills" USING btree ("user_id","name");--> statement-breakpoint
alter table "skills" enable row level security;
--> statement-breakpoint
alter table "skills" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "skills" to bibu_app;
--> statement-breakpoint
create policy app_select on "skills" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "skills" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "skills" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "skills" for delete to bibu_app using ("user_id" = public.app_user_id());
