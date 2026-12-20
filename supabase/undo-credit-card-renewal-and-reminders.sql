-- undo-credit-card-renewal-and-reminders.sql
-- ONLY use this if you are rolling the Cards changes back. FIRST put the previous app files back
-- (otherwise the Cards page breaks), THEN run this.
-- WARNING: this DELETES the renewal_date column and every renewal date typed into it. Supabase will show
-- a "destructive operations" warning. That is expected for this file only.
-- It does NOT undo the reminder fix (that part only made something that failed start working, and removing
-- it would leave any reminders already saved on cards unable to be edited).
DROP TRIGGER IF EXISTS trg_cascade_reminders_credit_card ON public.credit_cards;
ALTER TABLE public.credit_cards DROP COLUMN IF EXISTS renewal_date;
