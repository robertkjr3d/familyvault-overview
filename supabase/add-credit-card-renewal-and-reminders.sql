-- add-credit-card-renewal-and-reminders.sql  (version 2, 20 Dec 2026)
-- WHAT: three small ADD-ONLY changes for the Cards tab.
--   1. adds ONE optional column, credit_cards.renewal_date (the date the annual fee / membership renews).
--   2. replaces the reminder check (validate_reminder_target) with the SAME function you have live now
--      (copied from your own Supabase, every existing case unchanged) plus ONE new case for credit cards.
--      Until now it had no "credit_card" case, so saving a reminder on a card failed.
--   3. adds the same "delete a record -> delete its reminders" trigger every other record type already has.
-- SAFE: no existing data is changed or removed. Existing cards get an empty renewal date (NULL).
--       It can be run twice with no harm. credit_cards already has household-only row-level security and
--       full-table grants, which cover a new column.
-- WHEN: run this BEFORE uploading the matching app files (the Cards form asks for the new column).
-- HOW:  Supabase -> SQL Editor -> New query -> paste this whole file -> Run. Expect "Success. No rows returned".
--       Then run check-credit-card-renewal-and-reminders.sql (expect 1 | 1 | 1).
-- UNDO: undo-credit-card-renewal-and-reminders.sql (only AFTER the old app files are back).

ALTER TABLE public.credit_cards
  ADD COLUMN IF NOT EXISTS renewal_date date;

CREATE OR REPLACE FUNCTION public.validate_reminder_target()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_exists boolean := false;
BEGIN
  IF NEW.entity_type IS NULL OR NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'reminders.entity_type and reminders.entity_id are required';
  END IF;

  IF NEW.household_id IS NULL THEN
    RAISE EXCEPTION 'reminders.household_id is required for entity integrity checks';
  END IF;

  IF NEW.entity_type = 'property' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = NEW.entity_id
        AND p.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'loan' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.loans l
      WHERE l.id = NEW.entity_id
        AND l.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'insurance' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.insurance_policies i
      WHERE i.id = NEW.entity_id
        AND i.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'investment' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.investments i
      WHERE i.id = NEW.entity_id
        AND i.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'savings' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.savings_accounts s
      WHERE s.id = NEW.entity_id
        AND s.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'health' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.health_conditions h
      WHERE h.id = NEW.entity_id
        AND h.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'inventory' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.inventory_items ii
      WHERE ii.id = NEW.entity_id
        AND ii.household_id = NEW.household_id
    ) INTO v_exists;

  ELSIF NEW.entity_type = 'other_asset' THEN
    IF to_regclass('public.other_assets') IS NULL THEN
      RAISE EXCEPTION 'entity_type other_asset is not available: public.other_assets does not exist';
    END IF;

    EXECUTE
      'SELECT EXISTS (
         SELECT 1 FROM public.other_assets oa
         WHERE oa.id = $1
           AND oa.household_id = $2
       )'
    INTO v_exists
    USING NEW.entity_id, NEW.household_id;

  ELSIF NEW.entity_type = 'credit_card' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.credit_cards cc
      WHERE cc.id = NEW.entity_id
        AND cc.household_id = NEW.household_id
    ) INTO v_exists;

  ELSE
    RAISE EXCEPTION 'Unsupported reminders.entity_type: %', NEW.entity_type;
  END IF;

  IF NOT v_exists THEN
    RAISE EXCEPTION
      'Invalid reminder target: type=% id=% household_id=%',
      NEW.entity_type,
      NEW.entity_id,
      NEW.household_id;
  END IF;

  RETURN NEW;
END;
$function$
;

DO $trg$
BEGIN
  IF to_regprocedure('public.cascade_reminders_for_entity()') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_trigger
       WHERE tgrelid = 'public.credit_cards'::regclass
         AND tgname = 'trg_cascade_reminders_credit_card'
     ) THEN
    CREATE TRIGGER trg_cascade_reminders_credit_card
      AFTER DELETE ON public.credit_cards
      FOR EACH ROW EXECUTE FUNCTION public.cascade_reminders_for_entity('credit_card');
  END IF;
END
$trg$;
