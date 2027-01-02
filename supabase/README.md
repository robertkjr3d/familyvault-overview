# supabase/

The **live Supabase database is the source of truth.** This folder holds these files:

- `schema.sql` — a description of the live database's structure (tables, security rules, functions, views, triggers, file buckets). No user data. **Read-only reference: never run it.** Its first line shows when it was generated.
- `dump-schema.sql` — the read-only query that produces `schema.sql`. Instructions are at its top.
- `add-feedback.sql` (29 Dec 2026) — adds the `feedback` table (app users can add, nobody can read it through the app). Already run on the live database. Read messages in the SQL Editor.
- `add-estate-by-member.sql` (2 Jan 2027) — adds the `estate_member_items` table (who has done which estate document). Already run on the live database. Rollback: `undo-add-estate-by-member.sql` (deletes those ticks).
- `sample-family-seed.sql` — rebuilds the shared "Sample family — FamilyHub SG" household that guests look at. Safe to re-run: it only touches that one household and is all-or-nothing. Every date counts from the day it runs. The date rules in its header must be kept when editing, or the sample will show wrong "overdue" lines.
- `sample-family-check.sql` — read-only. Run it after the seed and compare the `got` column with `expected`.
- `sample-family-schedule.sql` — creates the nightly job `refresh-sample-family` (02:15 Singapore time = 18:15 UTC) so nobody has to re-run the seed. **The job holds its own copy of the seed.** If `sample-family-seed.sql` ever changes, paste and run this file again (it replaces the job). Stop the job with `SELECT cron.unschedule('refresh-sample-family');`.
- `check-sample-refresh-job.sql` — read-only. Shows that the job exists, its schedule, its last run, and which version of the sample data it holds.
- `add-member-monthly-income.sql` — adds the optional column `members.monthly_income` (used only by the dashboard Insurance Cover Check). Add-only, safe to run twice. Run it BEFORE deploying the app version that reads the column. Check with `check-member-monthly-income.sql` (read-only; expect 1 and 1 afterwards). Rollback: `undo-add-member-monthly-income.sql` (deletes the column; put the old app files back first).
- `add-credit-card-renewal-and-reminders.sql` (20 Dec 2026) and `add-credit-card-audit-trail.sql` (24 Dec 2026) — both already run on the live database. They are kept as a record; a rebuild from `schema.sql` / the recovery kit already includes what they add. The `check-` and `undo-` files with the same name belong to them.

## The one rule
After **any** change to the database structure (SQL pasted into the SQL Editor), re-run `dump-schema.sql` and replace `schema.sql`. The git history of `schema.sql` is then the change log, so there is no folder of migration files to keep in sync. Cron jobs are not part of `schema.sql`, and data-only changes (such as the sample family seed) need no re-dump.

## Cron jobs (not in schema.sql)
`delete-old-guests` (daily 20:30 UTC), `refresh-sample-family` (nightly 18:15 UTC), `purge-orphan-audit-log` (daily 20:45 UTC), `purge-old-error-logs` (daily 20:50 UTC). Their definitions are kept in the Drive recovery kit (`schema-rebuild.sql`, which points to `sample-family-schedule.sql` for the sample job).

## For an auditor (human or AI)
Trust `schema.sql` over anything else in the repo about database security, and check its date. If it looks out of date, ask for a fresh dump.
