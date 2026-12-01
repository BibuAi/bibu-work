CREATE TABLE "passkey" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"user_id" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" integer NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"aaguid" text
);
--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "passkey_user_idx" ON "passkey" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "passkey_credential_idx" ON "passkey" USING btree ("credential_id");--> statement-breakpoint
alter table "passkey" enable row level security;
--> statement-breakpoint
alter table "passkey" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "passkey" to bibu_system;
--> statement-breakpoint
create policy sys_select on "passkey" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "passkey" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "passkey" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "passkey" for delete to bibu_system using (true);
