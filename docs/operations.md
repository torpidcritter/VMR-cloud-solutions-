# Operations runbook

How to deploy, roll back, monitor, back up and restore the website and admin panel.
Written for whoever looks after the Vercel and Neon accounts.

## What runs where

| Part | Where | Holds |
| --- | --- | --- |
| Website and admin panel | Vercel (Next.js) | Code only |
| Database | Neon Postgres (`DATABASE_URL`) | Applications, candidates, openings, clients, users, audit log, email queue |
| Resumes | Vercel Blob, private (`BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`, added when the store is connected) | Uploaded CV files and their JSON records |
| Email | Your SMTP server (`SMTP_*`, `MAIL_FROM`) | Nothing is stored there by the site |
| Hourly job | `/api/cron/reminders` (`CRON_SECRET`): Vercel Cron daily at 08:00 IST, GitHub Actions every hour in between | Reminders, email retries, daily audit and file clean-up |
| Off-site backup | GitHub Actions → `.github/workflows/backup.yml`, nightly | Encrypted copies of the database and every resume, in an S3-compatible bucket |

## Deploying

1. Push to the branch. Vercel builds a preview deployment.
2. Check the preview: sign in to `/admin`, open an application, and call `/api/health` (see Monitoring).
3. Promote to production (merge to `main`, or "Promote" in Vercel).

Database changes run as part of the deploy. `vercel.json` sets the build command to
`npm run build && npm run db:migrate`: once the site has built, `scripts/migrate.ts` applies any new
changes, and the build log says what it did (`[migrate] production: schema 10 → 11 …` or
`schema is current`). If a change fails, the deploy fails and the previous deployment keeps
serving. Each change after the first runs in one transaction and is recorded in
`schema_migrations`, so a failed change leaves the database as it was. If two deploys run at once,
only one applies it.

The app still checks the schema when it first connects and applies anything missing, as a safety
net (and for local development). On Vercel that should find nothing; if it ever does, the log
shows `db.migrated_at_runtime`, which means the deploy step was skipped.

Preview deployments migrate the database they are connected to. Use Neon's database branch per
preview (Vercel → Neon integration → "Create a database branch for preview deployments") so a
pull request never changes the production database. If previews share the production database,
set `SKIP_DB_MIGRATIONS=1` for the Preview environment in Vercel.

All changes so far only add tables, columns, indexes and constraints. Older code keeps working on
the newer schema, which is what makes a rollback safe.

## Rolling back

1. Vercel → the project → Deployments → pick the last good production deployment → **Instant Rollback**.
2. Call `/api/health`. It should answer `200` with `"schema": "current"` (a newer schema counts as current).
3. Nothing needs to be done in the database. Do not delete rows from `schema_migrations`.

If a future change ever removes or renames a column, its pull request must say so, and the rollback
for that release needs a database restore (below) instead.

## Monitoring

`GET /api/health` answers:

- `200 {"status":"ok","database":"ok","schema":"current"}` when the site can take submissions.
- `503` with `"database":"down"` when Neon can't be reached, or `"schema":"behind"` when the
  database is older than the code.

With the header `Authorization: Bearer <CRON_SECRET>` it also reports storage, email, the number of
emails waiting to be retried (`outbox.pending`), emails that gave up (`outbox.gaveUp`) and the
response time. Never put the secret in a public monitor's URL.

**Uptime check (built in).** `.github/workflows/uptime.yml` calls the health check every 15 minutes
(GitHub can delay scheduled runs by a few minutes) and fails, three tries in a row, when the site
doesn't answer 200. GitHub emails failed scheduled runs to the repository's admins. With the
`CRON_SECRET` repository secret it also fails when the hourly job hasn't run for 3 hours, and warns
about emails that gave up.

**Set up (needs VMR, once):** the same `SITE_URL` variable and `CRON_SECRET` secret as the hourly job
(see above). Until `SITE_URL` is set the check only prints a notice. For alerts within a
minute, also point an external monitor (UptimeRobot, Better Stack) at the same URL; the plain URL
reveals nothing.

**In-app and email alerts (built in).** Once a day, from 08:00 IST, the hourly job tells every
active Super Admin, in the bell menu and by email when email works, about:

- team emails about new submissions that failed for good since the last alert;
- an off-site backup that hasn't run for 36 hours, or that stopped because the store looked empty.

**Logs:** server errors are written as one JSON object per line (`{"time","level","event",...}`)
and appear in Vercel → Logs. Useful events to search for:

| Event | Means |
| --- | --- |
| `careers.save_failed`, `cv.save_failed` | A submission couldn't be saved to the database (it was still emailed if email works) |
| `careers.storage_failed`, `cv.storage_failed` | A resume couldn't be written to Blob storage |
| `careers.resume_not_kept` | A resume could neither be stored nor emailed, so the application was refused and the applicant asked to try again. Check that a Blob store is connected to the project and that SMTP is set up |
| `careers.notify_failed`, `cv.notify_failed` | The team email failed; if the submission was saved, it was queued (`outbox.queued`) |
| `careers.not_saved`, `cv.not_recorded` | Neither the database nor email took a submission (the applicant was told to try again, or the CV is only in storage) |
| `outbox.retry_failed`, `outbox.gave_up` | A queued email failed again, or failed its last attempt; see below |
| `health.database_down` | The health check couldn't reach the database |
| `cron.done` | The hourly job ran, with counts of what it did (`daily: true` on the run that did the day's clean-up) |
| `alerts.raised` | The daily alert went to the Super Admins (which alerts) |
| `db.migrated_at_runtime` | The app applied a database change itself; the deploy step didn't run (see Deploying) |

## When email fails

If the email to the team fails after a submission was saved, the email goes into a queue
(`notification_outbox`) with the resume attached by reference. The hourly job retries it, waiting
longer after each failure, up to 6 attempts. Two runs at once can't send it twice.

- The admin panel's Settings page shows an amber notice while emails are waiting or have given up.
- Every submission is in the admin panel whatever happens to its email, so nothing is lost.
- To retry sooner after fixing SMTP, call the hourly job by hand:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://vmrcloudsolutions.com/api/cron/reminders`

If the database is down but email works, the application is still emailed to the team with the
resume, and the applicant sees success. If both are down, the applicant is told to try again
later. The site never shows success for a submission it couldn't keep.

## The hourly job

`/api/cron/reminders` is called every hour. Vercel's Hobby plan allows its own cron only once a day,
so Vercel calls it at 08:00 IST (`vercel.json`) and `.github/workflows/hourly-job.yml` calls it at
half past every hour. Each run:

- retries team emails that failed to send;
- emails each interview panel once, about 24 hours before the interview, with a calendar file;
- from 08:00 IST, posts the day's in-app reminders for due tasks and follow-ups (each task once a day);
- on the first run of each IST day, deletes audit entries past the retention period and stored files
  nothing points to.

**Set up (needs VMR, once):** GitHub → Settings → Secrets and variables → Actions: add the variable
`SITE_URL` = `https://vmrcloudsolutions.com` and the secret `CRON_SECRET` (the same value as in
Vercel). Without them only the daily Vercel run happens, and everything still works, just less often.
On a Vercel Pro plan you can set the `vercel.json` schedule to `"30 * * * *"` and delete the workflow.

Every step claims its work in the database first (`interviews.reminded_at`, `tasks.reminded_on`,
`job_runs`), so overlapping runs, or a run by hand, never send anything twice. Settings → Connections
shows when it last ran.

## Backups

**Database (Neon).** Neon keeps a history of every change and can restore the database to any moment
inside the plan's restore window. Check the window for your plan in the Neon console
(Project → Settings / Backup & Restore). For recruitment data a window of at least 7 days is
recommended, which may need a paid plan.

**Off-site copy (database and resumes).** `.github/workflows/backup.yml` runs every night at 03:00 IST
(and on demand from GitHub → Actions → Off-site backup → Run workflow). It:

1. dumps the database with `pg_dump` (version 17, which reads Neon 16 and 17);
2. copies every resume and CV record that isn't in the backup yet;
3. encrypts everything before it leaves the runner (AES-256-GCM with `BACKUP_ENCRYPTION_KEY`);
4. keeps 30 days of database dumps (always at least the newest three), and removes a resume from the
   backup 30 days after it was deleted from the site, so an erasure request is honoured within the
   retention period and an accidental delete can still be recovered. `BACKUP_RETENTION_DAYS` (a
   repository variable) changes both.

If most of the backed-up files are suddenly missing from Blob, it removes nothing and fails with a
warning instead (a wrong token looks like an empty store). Settings → Connections shows when the
backup last ran, and turns amber after 36 hours.

**Set up (needs VMR, once).**

1. Create a private bucket on any S3-compatible service outside Vercel and Neon, for example
   Cloudflare R2 (no download fees) or Backblaze B2, and an access key limited to that bucket.
2. In Vercel → Storage → the Blob store → create a read-write token (`BLOB_READ_WRITE_TOKEN`).
3. Generate an encryption key, e.g. `openssl rand -base64 32`, and **store a copy in your password
   manager**. Without it the backup cannot be read; nobody can recover it.
4. GitHub → the repository → Settings → Secrets and variables → Actions → add the secrets:

   | Secret | Value |
   | --- | --- |
   | `BACKUP_ENCRYPTION_KEY` | the key from step 3 |
   | `BACKUP_S3_BUCKET` | bucket name |
   | `BACKUP_S3_ENDPOINT` | e.g. `https://<account-id>.r2.cloudflarestorage.com` (leave out for AWS) |
   | `BACKUP_S3_REGION` | `auto` for R2, the bucket's region elsewhere |
   | `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | the key from step 1 |
   | `BLOB_READ_WRITE_TOKEN` | from step 2 |
   | `DATABASE_URL` | the production Neon connection string |

5. Actions → Off-site backup → Run workflow, and check the log ends with `[backup] files: …`.

Until the secrets are added, the nightly run only prints a notice.

**Restoring resumes from the backup.** On any machine with Node 22 and this repository:

```sh
npm ci
export BACKUP_ENCRYPTION_KEY=… BACKUP_S3_BUCKET=… BACKUP_S3_ENDPOINT=… BACKUP_S3_REGION=… \
       BACKUP_S3_ACCESS_KEY_ID=… BACKUP_S3_SECRET_ACCESS_KEY=…
npm run backup -- restore-files ./restored      # every file, decrypted, at its original path
```

Upload the files back to the Blob store at the same paths (the paths are what the database refers
to), e.g. with `vercel blob put` or the Blob dashboard.

**Restoring the database from the backup.**

```sh
npm run backup -- get "$(npm run -s backup -- latest-database)" vmr.dump.enc
npm run backup -- decrypt vmr.dump.enc vmr.dump
```

Then follow "From a `pg_dump` file" below.

## Restoring the database

1. In the Neon console, open the project → **Backup & Restore** (or Branches) and restore to a
   **new branch** at the time just before the problem. Don't overwrite the main branch yet.
2. Copy that branch's connection string. Check the data with `psql`, for example
   `SELECT max(created_at) FROM applications;`.
3. Either restore the main branch from that point in Neon, or set `DATABASE_URL` in Vercel to the
   new branch's connection string and redeploy.
4. Call `/api/health`. If it says `"schema":"behind"`, run `npm run db:migrate` with that
   `DATABASE_URL` (or redeploy, which runs it), then call it again.
5. Anything submitted after the restore point and before the restore is lost from the database,
   but every application from that period was also emailed to the team (subject
   "Job application: …"), so it can be entered again from those emails.

From a `pg_dump` file instead: create an empty Neon branch or database, then
`pg_restore --no-owner --dbname "$NEW_DATABASE_URL" vmr-YYYY-MM-DD.dump`, and continue from step 3.

Practise a restore to a new branch once before going live, and note how long it took.

Drill record, 26 Nov 2026 (local PostgreSQL 16, not yet Neon): all 10 migrations applied to an empty
database; 412 rows in 31 tables dumped and restored with the commands above in 0.1 s and 0.3 s; every
table matched by row count and checksum; the audit log was still append-only after the restore. The
previous release (H2) also passed its browser tests against the schema-10 database, which confirms
that rolling back needs no database step.

## Automated checks

- `npm test`: unit and integration tests against an embedded Postgres (PGlite).
- `npm run test:pg`: the same tests against a real Postgres server (`TEST_DATABASE_URL`, default
  `postgres://postgres:postgres@localhost:5432/postgres`); each test file gets its own database.
  `tests/sql-queries.test.ts` runs every hand-written query the other tests don't reach.
- `npm run build:e2e && npm run test:e2e`: browser, concurrency and load tests against a real
  production build. See `tests/e2e/README.md`.
- `.github/workflows/ci.yml` runs lint, type checks, both test suites and the build on every push
  and pull request, plus the database tests and the deploy-time migration against Postgres 17.
