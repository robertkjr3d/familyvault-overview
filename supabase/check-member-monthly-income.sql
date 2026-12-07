-- check-member-monthly-income.sql  (READ-ONLY: changes nothing)
-- Run before add-member-monthly-income.sql: expect column_ok = 0 and check_ok = 0.
-- Run after it:                              expect column_ok = 1 and check_ok = 1.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'members'
      AND column_name = 'monthly_income' AND data_type = 'numeric'
      AND is_nullable = 'YES') AS column_ok,
  (SELECT count(*) FROM pg_constraint
    WHERE conrelid = 'public.members'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%monthly_income%') AS check_ok;
