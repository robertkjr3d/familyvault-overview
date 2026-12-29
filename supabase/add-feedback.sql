-- Adds one new table for feedback and "how did you hear about us". Changes nothing that exists.
begin;
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  heard_from text check (char_length(heard_from) <= 40),
  message text check (char_length(message) <= 1000),
  created_at timestamptz not null default now(),
  check (heard_from is not null or message is not null)
);
alter table public.feedback enable row level security;
-- People can only add. Nobody can read, edit or delete through the app.
revoke all on public.feedback from anon, authenticated;
grant insert (heard_from, message) on public.feedback to authenticated;
create policy "add own feedback" on public.feedback
  for insert to authenticated with check (user_id = auth.uid());
-- At most 20 a day per person, so nobody can flood the database.
create or replace function public.feedback_daily_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.feedback
      where user_id = new.user_id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'daily feedback limit reached';
  end if;
  return new;
end $$;
revoke all on function public.feedback_daily_cap() from public, anon, authenticated;
create trigger feedback_daily_cap before insert on public.feedback
  for each row execute function public.feedback_daily_cap();
commit;

-- ROLLBACK (only to undo; deletes collected feedback):
-- drop table public.feedback; drop function public.feedback_daily_cap();
