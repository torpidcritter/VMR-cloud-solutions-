# VMR Cloud Solutions: Project Handbook

As of 2 Dec 2026. The same handbook, with a drawn architecture diagram, is kept as a shared doc in the project. For deploy, rollback, backup and restore detail, see [`operations.md`](operations.md).

## 1. Overview

VMR Cloud Solutions runs one Next.js application that serves two things: the public company website and a private recruitment admin panel at `/admin`. Both are deployed together on Vercel, store data in a Neon Postgres database, keep resumes in private Vercel Blob storage, and send email through the company's SMTP server.

| Part | Who uses it | What it does |
| --- | --- | --- |
| Public website | Clients, SAP service integrators, job seekers | Presents VMR as a specialist SAP recruitment and staffing partner plus technology services; lists live job openings; takes job applications, CV uploads and contact enquiries |
| Admin panel (ATS/CRM) | VMR recruiters, HR, the SAP Practice sales team, management | Tracks every application through a 10-stage pipeline, keeps one profile per candidate, schedules interviews, manages clients and job openings, sends templated email, tracks tasks, reports analytics, and records an audit trail |

This handbook reflects `main` as of 2 Dec 2026, which includes the admin panel and hardening (PR #6), the typography refresh (PR #7) and site-wide animations with self-hosted fonts (PR #8).

**Release history**

| PR | Change |
| --- | --- |
| #10 | Hourly job, migrations at deploy, nightly off-site backup, alerting, real-Postgres SQL tests, admin polish on phones |
| #9 | This handbook |
| #8 | Site-wide transitions and interactions; fonts self-hosted |
| #7 | Typography and visual polish |
| #6 | Admin panel: recruitment ATS/CRM (phases 1 to 6) with security and reliability hardening |
| #4 | CV form matches the hiring form (name as per PAN, preferred location) |
| #1 to #3 | Site extended into an SAP recruitment and staffing platform; UK/Europe wording and duplicate home sections removed |
| Initial | Corporate website, logo, dark mode, offices, 3D technology globe |

## 2. Public website

The public site is statically generated for speed; only the three form endpoints run on the server. Main navigation is Home, About Us, Services, SAP Expertise, Our Clients and Contact Us, with an **Upload Your CV** button in the header.

### Pages

| Page | Path | Content source |
| --- | --- | --- |
| Home | `/` | Hero with rotating 3D globe labelled with the roles ticked for it in **Website roles**, recruitment paths, client logo strip |
| About Us | `/about` | `src/content/company.ts` (values, timeline, offices) |
| Services | `/services`, `/services/[slug]` | SAP recruitment (`recruitment.ts`) plus 8 technology service pages generated from `services.ts`: SAP consulting, Java, Python, digital transformation, cloud, IT staffing, digital engineering, application support |
| SAP Expertise | `/sap-expertise` | SAP areas and their groups, edited in **Website roles** (built-in list in `recruitment.ts`) |
| Our Clients | `/clients` | Logo grid from `clients.ts` |
| Technology Expertise, Industries | `/technology`, `/industries` | `company.ts` |
| Careers | `/careers`, `/careers/[slug]` | Live job openings published from the admin panel; the career areas from **Website roles** when none are published (switchable in Settings) |
| Upload Your CV | `/upload-cv` | CV form for the talent bank |
| Contact | `/contact` | Contact form, offices, Head of SAP Practice, HR team |
| Legal | `/privacy-policy`, `/terms`, `/cookie-policy` | Static text |
| SEO | `/sitemap.xml`, `/robots.txt` | Generated; `/admin` is excluded from search engines |

Company details, emails, phone numbers and social links all live in `src/content/site.ts`. Social icons appear in the footer as soon as a URL is added there.

### Forms

Each form shares one validation schema between the browser and the server, so both reject the same input.

| Form | Endpoint | Saves | Emails |
| --- | --- | --- | --- |
| Job application (on a job page or Careers) | `POST /api/careers` | Candidate + application in the database, resume in private Blob | `CAREERS_TO` / Settings applications address, resume attached |
| Upload Your CV | `POST /api/cv` | Candidate + talent-bank application, resume + JSON record (with consent time and version) in private Blob | `CV_TO`, then `CAREERS_TO`, then hr@ |
| Contact | `POST /api/contact` | Enquiry in the database | `CONTACT_TO` / Settings enquiries address |

Protection on every form:

- Requests from other websites are refused (Origin check).
- Bots are caught by a hidden honeypot field and a minimum fill time.
- Each IP may submit 5 times per 10 minutes. The limit is kept in the database (IPs hashed), so it holds across all server instances.
- Resumes must be PDF, DOC or DOCX, up to 4 MB, and their bytes must match the extension. Files with macros, scripts, ActiveX or embedded files are refused. This is a structural check, not an antivirus scan.
- Job and CV forms require data-processing consent, recorded with its time and version.

The visitor only sees success once the submission was saved or emailed. If the database is down but email works, the application is emailed with the resume. If email fails after a save, the email is queued and retried by the hourly job. If neither works, the visitor is asked to try again later.

### Design system

- **Colours** are tokens in `src/app/globals.css`: brand blue `#427df4` (`#2a63db` for text on white), logo cyan `#00c8ff`, accent red `#ff4e3e`, and a navy scale for dark surfaces.
- **Typography**: the public site uses Source Serif 4 for headings and IBM Plex Sans for body text. The admin panel uses Inter and Manrope. All four are self-hosted variable WOFF2 files in `src/app/fonts` (SIL Open Font License), so builds never depend on Google Fonts.
- **Dark mode** follows the visitor's system setting and can be toggled in the header.
- **Motion**: scroll-reveal of sections, count-up numbers, a reading-progress bar, a pointer-following spotlight on cards, page transitions and a back-to-top button. Every effect switches off when the system asks for reduced motion.

### Common content changes

| To change | Edit |
| --- | --- |
| Company details, contacts, social links | `src/content/site.ts` |
| SAP recruitment services, SAP areas | `src/content/recruitment.ts` |
| A technology service page | `src/content/services.ts` (one entry per page) |
| Values, timeline, industries, certifications | `src/content/company.ts` |
| Add a client logo | Put the logo in `public/clients/` (SVG, or WebP/PNG about 160 px tall), then add `{ name, logo, w, h }` to `src/content/clients.ts` |
| Job openings | Admin panel, Job Openings (no code change) |

## 3. Admin panel: access, roles and navigation

Every page, action and download checks the user's role on the server; the interface only hides what the server would refuse anyway.

### First-time setup

1. Connect a Neon Postgres database to the Vercel project (Storage, Create, Neon). Vercel adds `DATABASE_URL`, and tables are created on first use.
2. Add `ADMIN_SETUP_KEY` (any long secret phrase) under Settings, Environment Variables, and redeploy.
3. Open `/admin/setup`, enter the key and create the first **Super Admin**. The setup page stops working once any admin exists, and the key can then be removed.
4. Add colleagues under **Users**. Each gets a temporary password and must choose their own at first sign-in.

### Signing in

- Email and password at `/admin/login`, followed by a 6-digit code from an authenticator app if two-step sign-in is turned on (set up under **Security**).
- Sessions last 8 hours, and end after 60 minutes without activity.
- Five wrong passwords lock the account for 15 minutes. Sign-in is also rate-limited per IP.
- Lost authenticator: use a one-time recovery code, or ask a Super Admin to reset it.

### Roles

| Role | Can do |
| --- | --- |
| Super Admin | Everything, including users, settings, the activity log, merging candidates, and deleting records. The only role that can correct a Hired application back to Offer Released |
| Recruiter / HR | Openings (including client names), candidates, pipeline, interviews, talent pools, clients, emails to candidates, bulk actions, analytics, resumes, CSV export |
| Sales (SAP Practice) | Clients and enquiries; view openings and applications; tasks; analytics without client-to-opening links; download resumes. Candidate contact details are masked |
| Viewer | Read-only dashboard, openings, applications and enquiries; their own tasks. Candidate contact details are masked |

Permissions per role are defined in `src/lib/auth/permissions.ts`.

**Recruiters' own records only** (Settings, Recruiter access; off by default). When on, a recruiter sees an application only if it is assigned to them, on an opening they recruit for, or not yet claimed by anyone (no recruiter and no opening, such as new CV uploads and general Careers applications). They see a candidate they own or one with such an application, and interviews they sit on. Lists, search, profiles, resume downloads, exports, bulk actions, matching and the dashboard's recent list all follow it, because the check is in the data layer (`src/lib/auth/scope.ts`). Dashboard and analytics totals stay team-wide; task titles linked to a hidden candidate still show the name. Super Admins, Sales and Viewers are not affected.

### Navigation

| Group | Pages |
| --- | --- |
| Overview | Dashboard, My work, Analytics |
| Recruitment | Pipeline, Applications, Interviews, Tasks |
| People | Candidates, Talent pools |
| Business | Clients, Job Openings, Website roles, Enquiries |
| Admin | Users, Activity, Settings (with Email templates) |

The bell opens **Notifications**; the account menu leads to **Security** (two-step sign-in, recovery codes, your own sign-ins) and **Change password**. On phones the menu opens as a drawer. The panel has light and dark themes.

## 4. Admin features guide

### Dashboard and My work

- **Dashboard** shows new applications, the shortlist, upcoming interviews and open enquiries, with quick date ranges (Today, Yesterday, Past 7 days, This month, Past 30 days, All time). All dates follow India time (IST).
- **My work** is each recruiter's own page: assigned applications, their interviews, tasks and follow-ups due, and placements this month against a monthly target.

### Job openings

Openings move through **Draft, Published, Paused, Closed**. Only Published openings appear on `/careers` and get a job page. Each opening records title, SAP module, skills, location, work mode (Onsite, Hybrid, Remote), employment type (Permanent, Contract, Contract-to-hire, Internship), experience band, assigned recruiters and, optionally, the client.

The client name is confidential: visible only to roles with permission and never sent to the public site. Openings can be duplicated. The **Matches** tab ranks talent-bank candidates against the opening.

### Applications and the pipeline

Every job application, careers-form submission, CV upload or recruiter-added candidate becomes an application with a source (Job opening, Careers form, CV upload, Added by recruiter). The stages are:

1. New Application
2. Screening
3. Shortlisted
4. Interview Scheduled
5. Interview Completed
6. Selected
7. Offer Released
8. Hired

**Rejected** and **On Hold** sit outside the main flow. The server enforces three rules on every move:

- A move to Hired needs Interview Completed, Selected or Offer Released first.
- Hired is final. Only a Super Admin can correct it back to Offer Released.
- A Rejected application can only be reopened at New, Screening, Shortlisted or On Hold.

**Pipeline** is a Kanban board; drag a card to move it. **Applications** is the filterable list (stage, opening, source, recruiter, dates) with notes, recruiter assignment and stage history per application.

**Bulk actions** on a selection: change stage, assign a recruiter, add a tag, set a follow-up date, download resumes as one ZIP, or export as CSV. Moves that break the rules are skipped and reported.

### Candidates

One profile per email address. A profile holds contact details, current title, SAP specialisation, skills, experience, current and preferred location, availability, notice period, priority (Low, Normal, High, Urgent), follow-up date, tags, notes and files.

- **Timeline**: every application, stage change, interview, email and note, plus field-level change history.
- **Edit conflicts**: if a colleague saved the profile after you opened it, your save is refused with their name and time.
- **Duplicates**: likely duplicates (same phone or name) are flagged; a Super Admin can merge two profiles.
- **Public forms never overwrite curated fields**: a name typed into a public form is recorded on the application.
- **Resumes** are read for text, so search finds skills mentioned only in a resume.
- **Data export**: a candidate's full record can be exported for data-subject requests.

### Talent bank, pools and matching

The **Talent Bank** is everyone who uploaded a CV or was added by a recruiter without applying to an opening. **Talent pools** are named lists built by hand or by adding all matches for an opening.

Matching is rule-based (`src/lib/matching.ts`) and shows its reasons and gaps:

| Rule | Points | How it scores |
| --- | --- | --- |
| Skills | 50 | Each skill on the profile counts fully; found only in the resume counts 60% |
| SAP module | 15 | On the profile (specialisation, skills or title); 10 if only in the resume |
| Experience | 20 | At or above the opening's minimum; 10 if within a year of it |
| Location | 10 | Same city (current or preferred), or a remote role |
| Availability | 5 | Can join within 30 days |

Rules with nothing to compare are left out and the score is scaled to the rules that apply. "S/4HANA", "S/4 HANA" and "S4HANA" compare equal. **Put forward** turns a match into an application.

### Interviews

Scheduled from an application: round (Screening call, Technical rounds 1 and 2, Managerial, Client, HR), date and time in IST, mode (Video call, Phone, In person), link or address, and a panel. The form warns when a panel member has an overlapping interview.

- Status: Scheduled, Completed, Cancelled, No-show.
- Each panel member records feedback with a recommendation (Strong yes, Yes, Maybe, No).
- A calendar file (.ics) can be downloaded for each interview.
- The hourly job emails each panel once, about 24 hours before the interview.
- List and month calendar views.

### Clients and enquiries

**Clients** have a status (Prospect, Active, Inactive), contacts (one primary), requirements (Open, On hold, Filled, Cancelled), notes and history. Linked openings and placements show on the client page.

**Enquiries** move through New, Contacted, Converted, Closed, and can become a client in one step.

### Email to candidates

Compose from a candidate or application, optionally from a template. **Email templates** (under Settings) use merge fields written as `{{field}}`:

`candidate_first_name`, `candidate_name`, `position`, `recruiter_name`, `interview_round`, `interview_date`, `interview_time`, `interview_mode`, `interview_location`

The compose box previews live and warns about fields with no value. The client name is never a merge field. Sent emails stay on the candidate's timeline.

### Tasks and notifications

**Tasks** have an owner, due date, priority and an optional link to a candidate, application or client. Recruiters, Sales and Super Admins see the team's tasks and can filter by owner; Viewers see their own. From 08:00 IST each day, the hourly job posts in-app reminders for tasks due or overdue and for follow-ups that came due.

**Notifications** (the bell) collect assignments, reminders and other events addressed to you.

### Analytics

Any date range, every table exportable as CSV: conversion by stage, time to hire, time to first response, results by source, opening, recruiter (hires against targets) and client, interview statistics, weekly volume and skill demand. Sales users see analytics without client-to-opening links.

### Users, Settings and Activity (Super Admin)

- **Users**: invite with a role, change roles, deactivate, reset passwords and two-step sign-in. Deactivating or changing a role ends the user's sessions at once.
- **Typed-in roles**: the Role box takes any name. A built-in name (Super Admin, Recruiter / HR, Sales (SAP Practice), Viewer) works as before. A new name ("Talent Lead") asks which built-in role it *works like* and shows a checklist of permissions, pre-ticked from that role, to tick or untick. The role is kept for next time and listed under **Roles** on the Users page, where its name, permissions and description can be changed (applies at once to everyone holding it) or it can be removed once nobody holds it. Permission checks read the role's own list; "works like" sets what depends on the role itself (appearing in recruiter lists, Super Admin rules, the recruiters' own-records setting). Stored in `team_roles` (migration 12); `can()` in `src/lib/auth/permissions.ts` takes the signed-in user.
- **Settings**: where application and enquiry emails go, whether each is emailed, the Careers fallback list, log retention (90 days to 10 years, default 730), whether Super Admins must use two-step sign-in, and whether recruiters see only their own records. An amber notice shows while emails wait to be retried.
- **Activity**: the audit log (see section 5).

### Website roles (Super Admin)

Business, **Website roles** edits the roles the public site shows, without a code change. **SAP areas** are kept in groups (name, short description, icon); each area has a short name such as FI/CO and a line on what it covers. They fill the SAP Expertise and Services grids and the "main SAP specialisation" list on Upload CV (as "SAP FI/CO"), and are suggested in a job opening's SAP module field. **Roles candidates can apply for** fill the "Position applied for" list on Careers (Software Development Internship and Other are always added) and the career areas shown when no job is published. Tick **Sphere** on any of them to put it on the homepage globe; a live preview shows the result, with up to 40 labels (24 or fewer reads best). Rows can be added, reordered and removed; problems are marked before anything is saved, and saving updates the site at once and is recorded in Activity. **Built-in list** fills the editor with the original roles (saved only when you press Save). Stored in the `settings` table under the key `roles`; checks in `src/lib/site-roles.ts`.

## 5. Security, privacy and audit

### Accounts and sessions

- Passwords hashed with scrypt; temporary passwords must be replaced at first sign-in.
- Optional two-step sign-in (TOTP) with recovery codes; Settings can require it for Super Admins.
- httpOnly, secure session cookie: 8 hours, 60 minutes idle. Tokens stored hashed.
- 5 wrong passwords lock an account for 15 minutes; per-IP sign-in limit.
- Deactivation, role change or password reset ends sessions immediately.

### Data protection

- Roles checked on the server for every page, action and download.
- Viewer and Sales see candidates' email and phone masked.
- Client names on openings never reach the public site or email merge fields.
- Resumes live in private Blob storage under random IDs, streamed only to authorised users, every download logged.
- Selection downloads (ZIP, CSV) only accept requests from the admin pages.
- Job and CV forms record consent with time and wording version.
- Content-Security-Policy and security headers on every page; all SQL parameterised.

### Activity log

Records every change, every view of a candidate record or confidential client name, every download, and every sign-in attempt, with time, user, IP and browser. Filterable and exportable as CSV. Append-only (database triggers); once a day the hourly job deletes only entries older than the retention period.

### Known limits

- File checks are structural (including hidden JavaScript in PDFs, remote templates, DDE fields and embedded objects in Word files); there is no antivirus scanning.
- The off-site backup is nightly, so up to a day of new resumes could be missing from a restore.
- Copies of applications in the HR mailbox are outside the system's retention and deletion controls.

## 6. Architecture and tech stack

One Next.js application on Vercel serves both the website and the admin panel; all state lives in three managed services, so any deployment can be rolled back instantly.

```
  Visitors (clients, job seekers)          VMR team (recruiters, HR, sales, admins)
              |  browse, apply                        |  sign in (password + 2-step)
              v                                       v
  +-------------------------- Vercel: one Next.js 15 app --------------------------+
  |  Public website + /api forms     Admin panel (/admin)     Hourly job (+ cron)  |
  +--------------------------------------------------------------------------------+
              |                                |                         |
              v                                v                         v
       Neon Postgres                 Vercel Blob (private)           SMTP server
   records, users, audit log          resumes, streamed to       team notifications,
     and email retry queue              admins only             candidate email, reminders
```

### Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15.5 (App Router), React 19.1, TypeScript 5 |
| Styling | Tailwind CSS v4, tokens in `globals.css`; lucide-react icons |
| Database | Neon Postgres via `@neondatabase/serverless`; PGlite for local development and tests |
| File storage | Vercel Blob, private store; local disk option for self-hosting |
| Email | Nodemailer over SMTP |
| Two-step sign-in | TOTP with QR codes (`qrcode`) |
| Scheduled work | Hourly job (Vercel Cron at 08:00 IST plus a GitHub Actions run every hour); nightly off-site backup and a 15-minute uptime check, both in GitHub Actions |
| Tests | Vitest (unit and integration) on PGlite and on a real Postgres 17 server, Playwright (browser, concurrency, load) |
| CI | GitHub Actions (`.github/workflows/ci.yml`) on every pull request and push to `main` |

### How the admin panel is built

- **Pages** are React Server Components under `src/app/admin/(panel)/`; each checks session and role before loading data.
- **Changes** go through Server Actions in `src/app/admin/actions/`. Each re-checks the permission, validates input, writes, and records an activity entry.
- **Data access** in `src/lib/data/` with hand-written, parameterised SQL (no ORM).
- **Downloads** are route handlers under `src/app/admin/api/`.
- **Schema changes** are versioned migrations in `src/lib/db/migrations.ts`, applied by `npm run db:migrate` as part of each deploy (the app still checks on first connect, as a safety net).

### Code layout

| Folder | Holds |
| --- | --- |
| `src/app/(site)/` | Public pages |
| `src/app/api/` | `careers`, `cv`, `contact`, `health`, `cron/reminders` |
| `src/app/admin/` | Admin pages, actions, login, setup, security, download routes |
| `src/components/` | `layout`, `sections`, `forms`, `ui`, `admin` |
| `src/content/` | Website copy |
| `src/lib/` | Form schemas, file checks, mailer, storage, matching, templates, logging |
| `src/lib/auth/` | Passwords, sessions, TOTP, permissions |
| `src/lib/data/` | Database queries per area |
| `src/lib/db/` | Database client, drivers and migrations |
| `scripts/` | Deploy migration and backup/restore tools |
| `.github/workflows/` | CI, hourly job, nightly backup, uptime check |
| `tests/` | Vitest suites; `tests/e2e/` browser and load tests |
| `docs/` | This handbook, operations runbook, design references |

## 7. Data model

31 tables, created by 11 versioned migrations. The centre is the candidate: one row per email, with any number of applications, each tied to an opening.

| Area | Tables | Notes |
| --- | --- | --- |
| Recruitment core | `candidates`, `applications`, `application_events`, `job_openings`, `opening_recruiters` | Applications carry stage, source, assignee, tags; events hold history and notes; candidates carry a version for edit-conflict checks |
| Files | `candidate_files` | Metadata and extracted text; bytes in Blob |
| Interviews | `interviews`, `interview_panel`, `interview_feedback` | Rounds, panel members, feedback |
| Talent | `talent_pools`, `talent_pool_members` | Named candidate lists |
| Clients (CRM) | `clients`, `client_contacts`, `client_requirements`, `client_events` | Client record, people, requirements, history |
| Enquiries | `enquiries` | Contact-form submissions |
| Work | `tasks`, `notifications`, `recruiter_targets` | To-dos, in-app notifications, monthly targets |
| Email | `email_templates`, `email_messages`, `notification_outbox` | Templates, sent emails, retry queue |
| Users and security | `admin_users`, `team_roles`, `admin_sessions`, `mfa_challenges`, `admin_recovery_codes`, `rate_limits` | Accounts, hashed sessions, two-step state, per-IP limits |
| Audit | `activity_log`, `login_events` | Append-only |
| System | `settings`, `schema_migrations`, `job_runs` | Settings (one JSON row); applied migrations; a ledger that makes once-a-day work run once even when jobs overlap |

Migrations only add tables, columns, indexes and constraints, each in one transaction, recorded in `schema_migrations`. They run during the deploy; if one fails, the deploy fails and the previous version keeps serving. That is what makes rollback safe without a database step.

## 8. Setup, deployment and environment variables

### One-time production setup

1. **Database**: Vercel, Storage, Create, Neon. Vercel adds `DATABASE_URL`.
2. **Resume storage**: Vercel, Storage, Create, Blob, access Private, connected to Production and Preview. Connect only one store.
3. **Email**: set `SMTP_*` and `MAIL_FROM`.
4. **Admin**: set `ADMIN_SETUP_KEY`, redeploy, create the first Super Admin at `/admin/setup`.
5. **Hourly job**: set `CRON_SECRET` (16+ characters) in Vercel. In GitHub (Settings, Secrets and variables, Actions) add the variable `SITE_URL` = `https://vmrcloudsolutions.com` and the same `CRON_SECRET` as a secret. Vercel runs the job at 08:00 IST; GitHub runs it every hour in between.
6. **Off-site backup**: add the `BACKUP_*` secrets in GitHub (encryption key and an S3-compatible bucket such as R2, B2 or S3). Until then the backup workflow does nothing. Steps are in `docs/operations.md`, under Backups.
7. **Monitoring**: the built-in uptime check uses the same `SITE_URL` and `CRON_SECRET`. For alerts within a minute, also add an external monitor on `/api/health`.
8. **Previews**: give preview deployments their own Neon database branch, or set `SKIP_DB_MIGRATIONS=1` for Preview, so a pull request never changes the production database.

### Environment variables

| Variable | Needed for | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Admin panel, saving submissions | Added by Vercel |
| `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` | Resume storage | Added by Vercel |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | Email | `SMTP_SECURE=true` only for port 465 |
| `MAIL_FROM` | Email | Sender name and address |
| `CONTACT_TO`, `CAREERS_TO`, `CV_TO` | Where form emails go | Defaults; Settings overrides them |
| `ADMIN_SETUP_KEY` | First Super Admin | Removable afterwards |
| `CRON_SECRET` | Hourly job, detailed health check | 16+ characters |
| `ADMIN_ORIGIN` | Links in reminder emails | Optional |
| `MAIL_TRANSPORT=log` | Local only | Prints emails to the console |
| `CV_STORAGE=local`, `CV_LOCAL_DIR` | Local or self-hosted | Resumes on disk |
| `DB_DRIVER=pglite`, `PGLITE_DIR` | Local only | Embedded Postgres |
| `DB_DRIVER=postgres` | Tests, self-hosting | A plain Postgres server |
| `SKIP_DB_MIGRATIONS=1` | Previews sharing the production database | Stops builds changing the schema |
| `SITE_URL` (variable), `CRON_SECRET`, `BACKUP_*` (secrets) | GitHub Actions | Hourly job, uptime check, off-site backup |

### Releasing and rolling back

1. Open a pull request; CI runs lint, type checks, tests and the build.
2. Check the Vercel preview: sign in to `/admin`, open an application, call `/api/health`.
3. Merge to `main`; Vercel deploys to production.
4. Call `/api/health` and expect `200` with `"schema":"current"`.

Rollback: Vercel, Deployments, last good deployment, Instant Rollback, then check `/api/health`. No database step is needed. Never delete rows from `schema_migrations`.

## 9. Operations

Full runbook: [`operations.md`](operations.md).

### Hourly job

1. Retries queued team emails, up to 6 attempts with growing waits.
2. Emails each interview panel once, about 24 hours before the interview, with a calendar file.
3. From 08:00 IST, posts the day's in-app reminders for due tasks and follow-ups.
4. On the first run of each IST day, deletes activity and sign-in entries past the retention period and stored files nothing points to.
5. Once a day, alerts Super Admins (bell and email) about team emails that gave up or a backup that is overdue.

Every step claims its work in the database first, so overlapping runs never send anything twice. Settings, Connections shows when the job and the backup last ran.

### Backups and alerts

- **Nightly off-site backup** (`.github/workflows/backup.yml`, 03:00 IST): a `pg_dump` of the database and every new resume, encrypted (AES-256-GCM) before upload to an S3-compatible bucket. Dumps are kept 30 days; resumes deleted on the site leave the backup after 30 days. Restore with `npm run backup -- restore-files <dir>`, `get` and `decrypt`.
- **Neon** also keeps point-in-time history within your plan's restore window.
- **Uptime check** (`.github/workflows/uptime.yml`) calls `/api/health` every 15 minutes and fails (GitHub emails the admins) if the site is down or the hourly job hasn't run for 3 hours.

Run the hourly job by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://vmrcloudsolutions.com/api/cron/reminders`

### Health check

- `200 {"status":"ok","database":"ok","schema":"current"}`: the site can take submissions.
- `503` with `"database":"down"` or `"schema":"behind"`.
- With `Authorization: Bearer <CRON_SECRET>`: storage, email, `outbox.pending`, `outbox.gaveUp`, response time.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Forms say "temporarily unavailable" | SMTP variables and Blob store; `/api/health` with the secret shows which is missing |
| Amber notice on Settings | Team emails queued, or the hourly job or backup is late; fix SMTP or the GitHub secrets, then run the job by hand |
| No interview reminder emails | `CRON_SECRET` set and SMTP working; look for `cron.done` in logs |
| User locked out | Wait 15 minutes, or a Super Admin resets the password |
| Lost authenticator | Recovery code, or a Super Admin resets two-step sign-in |
| `/api/health` says `schema: behind` | The deploy's migration step was skipped; redeploy, or call it again (the app applies missing migrations as a safety net) |
| Build fails at `db:migrate` | A migration failed; the previous deployment is still serving. Read the build log |

## 10. Developer guide

Needs only Node.js (22 in CI; 18.18+ works). No Postgres, SMTP or Vercel account needed locally.

```sh
npm install
cp .env.example .env.local
# website only: add MAIL_TRANSPORT=log and CV_STORAGE=local to .env.local
npm run dev

# website + admin panel with an embedded Postgres
DB_DRIVER=pglite PGLITE_DIR=./.data/pglite ADMIN_SETUP_KEY=dev npm run dev
# then open /admin/setup, enter "dev" and create a Super Admin
```

| Command | Does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm test` | Unit and integration tests (Vitest, embedded Postgres) |
| `npm run test:pg` | The same suite against a real Postgres server |
| `npm run db:migrate` | Apply database migrations (runs in every deploy) |
| `npm run typecheck`, `npm run lint` | TypeScript and ESLint |
| `npm run build:e2e`, `npm run test:e2e` | Playwright browser, concurrency and load scripts ([`tests/e2e/README.md`](../tests/e2e/README.md)) |

### Conventions

- Every change goes through a pull request; CI must be green before merging.
- Website copy belongs in `src/content/`.
- New permissions go in `src/lib/auth/permissions.ts` and are checked in both the page and the server action.
- Database changes: a new numbered entry in `MIGRATIONS`; only add, never edit an applied migration. A removal or rename must be called out in the PR with a rollback plan.
- SQL is always parameterised; sort columns come from whitelists.
- Every data-changing action records an activity entry.
- Dates shown to users are in IST.
- Forms never claim success they didn't achieve.

### Adding an admin feature

1. Migration for new tables or columns.
2. Data functions in `src/lib/data/<area>.ts`.
3. Server action in `src/app/admin/actions/<area>.ts` with permission check, validation and activity entry.
4. Page under `src/app/admin/(panel)/<area>/` and a navigation entry with its permission.
5. Tests in `tests/`, and an e2e step for user flows.
6. Check at phone width and in dark mode.

### Before go-live

See [`CONTENT-CHECKLIST.md`](../CONTENT-CHECKLIST.md). Also: add the GitHub secrets for the hourly job, backup and uptime check, run a restore drill from the off-site backup, and confirm the Neon restore window.
