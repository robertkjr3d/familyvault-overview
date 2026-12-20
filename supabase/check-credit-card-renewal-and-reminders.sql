-- check-credit-card-renewal-and-reminders.sql  (READ-ONLY: changes nothing)
-- Run before add-credit-card-renewal-and-reminders.sql: expect column_ok = 0, reminder_ok = 0, cascade_ok = 0.
-- Run after it:                                           expect column_ok = 1, reminder_ok = 1, cascade_ok = 1.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'credit_cards'
      AND column_name = 'renewal_date' AND data_type = 'date'
      AND is_nullable = 'YES') AS column_ok,
  (SELECT count(*) FROM pg_proc
    WHERE oid = 'public.validate_reminder_target()'::regprocedure
      AND pg_get_functiondef(oid) LIKE '%credit_card%') AS reminder_ok,
  (SELECT count(*) FROM pg_trigger
    WHERE tgrelid = 'public.credit_cards'::regclass
      AND tgname = 'trg_cascade_reminders_credit_card') AS cascade_ok;
