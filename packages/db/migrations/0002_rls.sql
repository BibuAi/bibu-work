revoke all on all tables in schema public from public;
--> statement-breakpoint
create or replace function public.app_user_id() returns text language sql stable as $$ select nullif(current_setting('app.user_id', true), '') $$;
--> statement-breakpoint
revoke all on function public.app_user_id() from public;
--> statement-breakpoint
grant execute on function public.app_user_id() to bibu_app, bibu_system;
--> statement-breakpoint
grant usage on schema public to bibu_app, bibu_system;
--> statement-breakpoint
alter table "account" enable row level security;
--> statement-breakpoint
alter table "account" force row level security;
--> statement-breakpoint
alter table "audit_log" enable row level security;
--> statement-breakpoint
alter table "audit_log" force row level security;
--> statement-breakpoint
alter table "automations" enable row level security;
--> statement-breakpoint
alter table "automations" force row level security;
--> statement-breakpoint
alter table "chatgpt_tokens" enable row level security;
--> statement-breakpoint
alter table "chatgpt_tokens" force row level security;
--> statement-breakpoint
alter table "files" enable row level security;
--> statement-breakpoint
alter table "files" force row level security;
--> statement-breakpoint
alter table "inbox" enable row level security;
--> statement-breakpoint
alter table "inbox" force row level security;
--> statement-breakpoint
alter table "invitations" enable row level security;
--> statement-breakpoint
alter table "invitations" force row level security;
--> statement-breakpoint
alter table "job_checkpoints" enable row level security;
--> statement-breakpoint
alter table "job_checkpoints" force row level security;
--> statement-breakpoint
alter table "jobs" enable row level security;
--> statement-breakpoint
alter table "jobs" force row level security;
--> statement-breakpoint
alter table "mcp_servers" enable row level security;
--> statement-breakpoint
alter table "mcp_servers" force row level security;
--> statement-breakpoint
alter table "memories" enable row level security;
--> statement-breakpoint
alter table "memories" force row level security;
--> statement-breakpoint
alter table "messages" enable row level security;
--> statement-breakpoint
alter table "messages" force row level security;
--> statement-breakpoint
alter table "notifications" enable row level security;
--> statement-breakpoint
alter table "notifications" force row level security;
--> statement-breakpoint
alter table "plugins" enable row level security;
--> statement-breakpoint
alter table "plugins" force row level security;
--> statement-breakpoint
alter table "projects" enable row level security;
--> statement-breakpoint
alter table "projects" force row level security;
--> statement-breakpoint
alter table "push_subscriptions" enable row level security;
--> statement-breakpoint
alter table "push_subscriptions" force row level security;
--> statement-breakpoint
alter table "session" enable row level security;
--> statement-breakpoint
alter table "session" force row level security;
--> statement-breakpoint
alter table "terminal_log" enable row level security;
--> statement-breakpoint
alter table "terminal_log" force row level security;
--> statement-breakpoint
alter table "threads" enable row level security;
--> statement-breakpoint
alter table "threads" force row level security;
--> statement-breakpoint
alter table "usage" enable row level security;
--> statement-breakpoint
alter table "usage" force row level security;
--> statement-breakpoint
alter table "user" enable row level security;
--> statement-breakpoint
alter table "user" force row level security;
--> statement-breakpoint
alter table "user_limits" enable row level security;
--> statement-breakpoint
alter table "user_limits" force row level security;
--> statement-breakpoint
alter table "user_settings" enable row level security;
--> statement-breakpoint
alter table "user_settings" force row level security;
--> statement-breakpoint
alter table "verification" enable row level security;
--> statement-breakpoint
alter table "verification" force row level security;
--> statement-breakpoint
alter table "workflow_runs" enable row level security;
--> statement-breakpoint
alter table "workflow_runs" force row level security;
--> statement-breakpoint
alter table "workflows" enable row level security;
--> statement-breakpoint
alter table "workflows" force row level security;
--> statement-breakpoint
grant select, insert, update, delete on "user_settings" to bibu_app;
--> statement-breakpoint
create policy app_select on "user_settings" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "user_settings" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "user_settings" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "user_settings" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "chatgpt_tokens" to bibu_app;
--> statement-breakpoint
create policy app_select on "chatgpt_tokens" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "chatgpt_tokens" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "chatgpt_tokens" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "chatgpt_tokens" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "projects" to bibu_app;
--> statement-breakpoint
create policy app_select on "projects" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "projects" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "projects" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "projects" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "threads" to bibu_app;
--> statement-breakpoint
create policy app_select on "threads" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "threads" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "threads" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "threads" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "jobs" to bibu_app;
--> statement-breakpoint
create policy app_select on "jobs" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "jobs" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "jobs" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "jobs" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "messages" to bibu_app;
--> statement-breakpoint
create policy app_select on "messages" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "messages" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "messages" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "messages" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "inbox" to bibu_app;
--> statement-breakpoint
create policy app_select on "inbox" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "inbox" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "inbox" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "inbox" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "files" to bibu_app;
--> statement-breakpoint
create policy app_select on "files" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "files" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "files" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "files" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "memories" to bibu_app;
--> statement-breakpoint
create policy app_select on "memories" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "memories" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "memories" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "memories" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "workflows" to bibu_app;
--> statement-breakpoint
create policy app_select on "workflows" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "workflows" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "workflows" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "workflows" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "workflow_runs" to bibu_app;
--> statement-breakpoint
create policy app_select on "workflow_runs" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "workflow_runs" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "workflow_runs" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "workflow_runs" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "automations" to bibu_app;
--> statement-breakpoint
create policy app_select on "automations" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "automations" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "automations" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "automations" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "mcp_servers" to bibu_app;
--> statement-breakpoint
create policy app_select on "mcp_servers" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "mcp_servers" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "mcp_servers" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "mcp_servers" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "plugins" to bibu_app;
--> statement-breakpoint
create policy app_select on "plugins" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "plugins" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "plugins" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "plugins" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "push_subscriptions" to bibu_app;
--> statement-breakpoint
create policy app_select on "push_subscriptions" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "push_subscriptions" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "push_subscriptions" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "push_subscriptions" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "notifications" to bibu_app;
--> statement-breakpoint
create policy app_select on "notifications" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "notifications" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "notifications" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "notifications" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "terminal_log" to bibu_app;
--> statement-breakpoint
create policy app_select on "terminal_log" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "terminal_log" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_update on "terminal_log" for update to bibu_app using ("user_id" = public.app_user_id()) with check ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_delete on "terminal_log" for delete to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert on "job_checkpoints" to bibu_app;
--> statement-breakpoint
create policy app_select on "job_checkpoints" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "job_checkpoints" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert on "usage" to bibu_app;
--> statement-breakpoint
create policy app_select on "usage" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "usage" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select, insert on "audit_log" to bibu_app;
--> statement-breakpoint
create policy app_select on "audit_log" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
create policy app_insert on "audit_log" for insert to bibu_app with check ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select on "user_limits" to bibu_app;
--> statement-breakpoint
create policy app_select on "user_limits" for select to bibu_app using ("user_id" = public.app_user_id());
--> statement-breakpoint
grant select on "user" to bibu_app;
--> statement-breakpoint
create policy app_select on "user" for select to bibu_app using ("id" = public.app_user_id());
--> statement-breakpoint
grant select, insert, update, delete on "user" to bibu_system;
--> statement-breakpoint
create policy sys_select on "user" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "user" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "user" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "user" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "session" to bibu_system;
--> statement-breakpoint
create policy sys_select on "session" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "session" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "session" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "session" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "account" to bibu_system;
--> statement-breakpoint
create policy sys_select on "account" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "account" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "account" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "account" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "verification" to bibu_system;
--> statement-breakpoint
create policy sys_select on "verification" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "verification" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "verification" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "verification" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "invitations" to bibu_system;
--> statement-breakpoint
create policy sys_select on "invitations" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "invitations" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "invitations" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "invitations" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "app_settings" to bibu_system;
--> statement-breakpoint
grant select, insert, update, delete on "runners" to bibu_system;
--> statement-breakpoint
grant select, update on "jobs" to bibu_system;
--> statement-breakpoint
create policy sys_select on "jobs" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "jobs" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
grant select, update on "threads" to bibu_system;
--> statement-breakpoint
create policy sys_select on "threads" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "threads" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
grant select, update on "automations" to bibu_system;
--> statement-breakpoint
create policy sys_select on "automations" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "automations" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
grant select, update, delete on "chatgpt_tokens" to bibu_system;
--> statement-breakpoint
create policy sys_select on "chatgpt_tokens" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "chatgpt_tokens" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "chatgpt_tokens" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert on "audit_log" to bibu_system;
--> statement-breakpoint
create policy sys_select on "audit_log" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "audit_log" for insert to bibu_system with check (true);
--> statement-breakpoint
grant select on "usage" to bibu_system;
--> statement-breakpoint
create policy sys_select on "usage" for select to bibu_system using (true);
--> statement-breakpoint
grant select, insert, update, delete on "user_limits" to bibu_system;
--> statement-breakpoint
create policy sys_select on "user_limits" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "user_limits" for insert to bibu_system with check (true);
--> statement-breakpoint
create policy sys_update on "user_limits" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
create policy sys_delete on "user_limits" for delete to bibu_system using (true);
--> statement-breakpoint
grant select, insert on "user_settings" to bibu_system;
--> statement-breakpoint
create policy sys_select on "user_settings" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_insert on "user_settings" for insert to bibu_system with check (true);
--> statement-breakpoint
grant insert on "notifications" to bibu_system;
--> statement-breakpoint
create policy sys_insert on "notifications" for insert to bibu_system with check (true);
--> statement-breakpoint
grant select, update on "workflow_runs" to bibu_system;
--> statement-breakpoint
create policy sys_select on "workflow_runs" for select to bibu_system using (true);
--> statement-breakpoint
create policy sys_update on "workflow_runs" for update to bibu_system using (true) with check (true);
--> statement-breakpoint
grant select on "app_settings" to bibu_app;
--> statement-breakpoint
grant select on "runners" to bibu_app;
