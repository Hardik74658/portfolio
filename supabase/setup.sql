-- Portfolio CMS schema for Supabase. Safe to run more than once.
-- Paste into Dashboard -> SQL Editor -> Run.
-- Only the admin account below may write; everyone may read.

-- 1. Who counts as the admin (must match VITE_SUPABASE_ADMIN_EMAIL).
create or replace function public.is_portfolio_admin()
returns boolean
language sql stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'admin@hardik21549.dev'
$$;

-- 2. Content: one row, key = 'main', holding the whole site as JSON.
create table if not exists public.content (
  key        text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.content enable row level security;

grant select on public.content to anon, authenticated;
grant insert, update, delete on public.content to authenticated;

drop policy if exists "content is public" on public.content;
create policy "content is public" on public.content
  for select to anon, authenticated using (true);

drop policy if exists "admin inserts content" on public.content;
create policy "admin inserts content" on public.content
  for insert to authenticated with check (public.is_portfolio_admin());

drop policy if exists "admin updates content" on public.content;
create policy "admin updates content" on public.content
  for update to authenticated
  using (public.is_portfolio_admin()) with check (public.is_portfolio_admin());

drop policy if exists "admin deletes content" on public.content;
create policy "admin deletes content" on public.content
  for delete to authenticated using (public.is_portfolio_admin());

-- 3. Live updates: open pages refresh as soon as the editor saves.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'content'
  ) then
    alter publication supabase_realtime add table public.content;
  end if;
end $$;

-- 4. File uploads: a public bucket (anyone can view, only the admin can change).
insert into storage.buckets (id, name, public, file_size_limit)
values ('portfolio', 'portfolio', true, 20971520)
on conflict (id) do update set public = true, file_size_limit = 20971520;

drop policy if exists "admin reads portfolio files" on storage.objects;
create policy "admin reads portfolio files" on storage.objects
  for select to authenticated using (bucket_id = 'portfolio' and public.is_portfolio_admin());

drop policy if exists "admin uploads portfolio files" on storage.objects;
create policy "admin uploads portfolio files" on storage.objects
  for insert to authenticated with check (bucket_id = 'portfolio' and public.is_portfolio_admin());

drop policy if exists "admin updates portfolio files" on storage.objects;
create policy "admin updates portfolio files" on storage.objects
  for update to authenticated using (bucket_id = 'portfolio' and public.is_portfolio_admin());

drop policy if exists "admin deletes portfolio files" on storage.objects;
create policy "admin deletes portfolio files" on storage.objects
  for delete to authenticated using (bucket_id = 'portfolio' and public.is_portfolio_admin());
