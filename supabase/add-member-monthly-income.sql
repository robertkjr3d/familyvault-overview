-- add-member-monthly-income.sql
-- WHAT: adds ONE optional column, members.monthly_income (a person's monthly salary before CPF).
--       Used only by the dashboard "Insurance Cover Check". Nothing else reads or writes it.
-- SAFE: it only ADDS a column. No existing data is changed or removed. Existing rows get an
--       empty value (NULL). It can be run twice with no harm ("IF NOT EXISTS").
--       No new access rules are needed: the members table already has household-only
--       row-level security and full-table grants, which cover a new column.
-- WHEN: run this BEFORE uploading the matching app files (the Members page asks for this column).
-- HOW:  Supabase -> SQL Editor -> New query -> paste this whole file -> Run.
--       You should see "Success. No rows returned".
--       Then run check-member-monthly-income.sql (expect column_ok = 1 and check_ok = 1).
-- UNDO: undo-add-member-monthly-income.sql (only AFTER the old app files are back).

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS monthly_income numeric
  CHECK (monthly_income IS NULL OR monthly_income >= 0);
