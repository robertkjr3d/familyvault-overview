-- undo-add-member-monthly-income.sql
-- ONLY use this if you are rolling the cover check back. FIRST put the previous app files back
-- (otherwise the Members page breaks), THEN run this.
-- WARNING: this DELETES the column and every income figure typed into it. Supabase will show a
-- "destructive operations" warning. That is expected for this file only.
ALTER TABLE public.members DROP COLUMN IF EXISTS monthly_income;
