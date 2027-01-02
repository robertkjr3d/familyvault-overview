-- Removes estate-by-member data. Only if you want to undo the feature.
drop table public.estate_member_items;
alter table public.members drop constraint members_id_household_key;
