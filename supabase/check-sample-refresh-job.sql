-- check-sample-refresh-job.sql: READ-ONLY. Shows whether the sample family refresh job exists, when it last
-- ran, and which version of the sample data it holds. Changes nothing.
-- WHAT YOU SHOULD SEE after the first night (Thursday 3 Dec 2026, after 3am Singapore time):
--   jobname refresh-sample-family | schedule 15 18 * * * | active true
--   has_old_dates false | has_final_dates true | last_status succeeded
-- (Before the first night, last_status and last_run are empty. That is normal.)
SELECT j.jobname,
       j.schedule,
       j.active,
       length(j.command) AS command_chars,
       position('(d - interval ''5 years'')' IN j.command) > 0 AS has_old_dates,
       position('((d - 4) - interval ''2 years'')' IN j.command) > 0 AS has_final_dates,
       (SELECT r.status FROM cron.job_run_details r WHERE r.jobid = j.jobid ORDER BY r.start_time DESC LIMIT 1) AS last_status,
       (SELECT r.start_time FROM cron.job_run_details r WHERE r.jobid = j.jobid ORDER BY r.start_time DESC LIMIT 1) AS last_run
FROM cron.job j
WHERE j.jobname = 'refresh-sample-family';
