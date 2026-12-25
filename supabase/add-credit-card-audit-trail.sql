-- Give credit cards the same automatic change log as the other money records.
-- ADDS one trigger. It does not delete, change or move any existing data.
-- Safe to run twice. Changes made before this runs are not logged.
--
-- To undo (cards stop being logged; rows already written stay):
--   drop trigger if exists audit_credit_cards on public.credit_cards;

create or replace trigger audit_credit_cards
  after insert or delete or update on public.credit_cards
  for each row execute function public.log_financial_audit();
