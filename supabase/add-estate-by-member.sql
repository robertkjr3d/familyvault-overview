-- Estate planning by member. Only adds things. Run once, before uploading the app files.
begin;
alter table public.members add constraint members_id_household_key unique (id, household_id);

create table public.estate_member_items (
  household_id uuid not null references public.households(id) on delete cascade,
  member_id uuid not null,
  item_id text not null,
  status text not null default 'todo' check (status in ('todo','progress','done','na')),
  external_url text check (external_url is null or external_url ~* '^https?://'),
  notes text check (char_length(notes) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (member_id, item_id),
  -- a row can only point at a member of the same household
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);
create index estate_member_items_household_idx on public.estate_member_items (household_id);
alter table public.estate_member_items enable row level security;
create policy estate_member_items_select on public.estate_member_items for select using (is_household_member(household_id));
create policy estate_member_items_insert on public.estate_member_items for insert with check (is_household_editor(household_id));
create policy estate_member_items_update on public.estate_member_items for update using (is_household_editor(household_id)) with check (is_household_editor(household_id));
create policy estate_member_items_delete on public.estate_member_items for delete using (is_household_editor(household_id));
grant select, insert, update, delete on public.estate_member_items to authenticated, service_role;
commit;
notify pgrst, 'reload schema';
select count(*) = 4 as ok from pg_policies where tablename = 'estate_member_items';
