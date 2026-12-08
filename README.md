# RPI Manpower Planner

A planner for the RPI Training Department: trainers, courses, sections, weekly hours, rooms, labs and workshops, and the weekly timetable, for batches that start at different times (for example one batch in August, the next in October, the next in January).

**Website:** https://abdulazizbinhadyan-star.github.io/rpi-manpower-planner/ — sign in with the account your planner admin gave you.

The website holds only the program. All data (trainers, plans, timetables) lives in a database that only signed-in members can read.

## What is inside

| Page | What it does |
| --- | --- |
| Dashboard | Readiness of the selected semester: sections without a trainer, trainers over their weekly limit, hiring need, room use, and a list of alerts with buttons that open the fix. |
| Timeline & load | Week-by-week grid: batch terms (overlaps hatched), demand per department, room use, and every trainer's weekly hours. |
| Course assignment | For each batch term, split each course's sections between trainers (qualified trainers first, with their current load), set rooms and online hours, and fill gaps automatically. |
| Timetable & rooms (stage 2) | After the hours are settled: build the weekly timetable automatically, then drag any session to another day, period or room. While dragging, cells turn green (free) or red (clash) and the clash is named. Sessions not yet placed wait in a tray. |
| Trainers | Trainers, weekly limits, status (active / vacancy / inactive) and qualifications. Click a name for their full-year load. |
| Batches & terms | Batches and the start and end of each semester. |
| Study plan | Programs and courses with lecture / lab / workshop / tutorial hours and suitable rooms. |
| Rooms, labs & workshops | Capacity and equipment, weekly supply versus demand. |
| Reports & scenarios | Scenarios (alternative plans) side by side, Excel export (including the Manpower sheet layout), backups, change log. |
| Users (admins) | Accounts, roles, password resets and the activity log. |
| Settings | Weekly limits per trainer, calculation rules, Smart assign weights, semesters and breaks, timetable periods. |

**Smart assign** proposes a full assignment and shows the result before anything changes: never above a trainer's weekly limit, only qualified trainers, locked assignments kept. A trainer's weekly load counts hours after online merge (sessions taught online together).

## Accounts and roles

There is no public sign-up. The planner admin adds each person on the **Users** page with a temporary password; they choose their own password at first sign-in.

| Role | Can |
| --- | --- |
| Admin | Everything, plus manage users and read the activity log. |
| Editor | Change plans, scenarios and timetables. |
| Viewer | Read everything; changes are not saved. |

Everyone sees the same plans. Changes are saved to the database as you work (the save status is in the top bar), and other signed-in members see them live. If two people change the same plan at once, the first save wins and the second person's version is kept as a copy, so nothing is lost. A plan on the server is deleted only when a person deletes it, and restoring a backup adds its plans as new plans. Signing in lasts for the browser tab; a new tab asks again.

## How it works

- `docs/` — the website (GitHub Pages). It loads the planner only after sign-in.
- `src/app.js`, `src/app.css`, `src/app.html` — the planner.
- `src/cloud.js`, `src/cloud.css` — website mode: sign-in, roles, saving to the database, live updates, Users page.
- `src/extract.js` — reads the Manpower Google Sheet export (.xlsx) into planner data. The same reader runs in the page ("Pull from sheet") and in Node (`src/sync.py`).
- `supabase/migrations/` — the database: tables, rules (row level security), roles.
- `supabase/functions/admin-users/` — the account service (create, reset, change role, remove) and the one-time first-admin setup.
- `src/build.py` — builds `docs/` (and a private single-file copy for offline use).

### Security

- Every table has row level security. Without signing in, the public key reaches no data at all.
- The activity log is written by the database itself (triggers on every plan and sheet-data change), so it cannot be skipped or forged from a browser.
- Plan data is cleaned (ids, numbers, dates) before any page shows it, and the database refuses unsafe plan ids.
- The database refuses to leave the planner without an admin.
- Only members can read; only admins and editors can write; only admins can read the activity log or manage accounts.
- Accounts are created and changed only by the `admin-users` function, after it checks that the caller is an admin.
- The first admin account is created once, with a one-time setup code; after that the setup is closed.
- Sheet data is pushed with one-time tokens that expire after 15 minutes. No long-lived key is stored anywhere.
- The website sends a strict Content-Security-Policy that allows exactly one library file (pinned version, integrity hash) and no frames.
- The sign-in session is kept in the browser tab only, so other sites on the same github.io address cannot read it.
- Names and other private configuration are not in this repository: they live in the database.

## Updating the data from the Manpower sheet

The sheet is read on a computer that has the private files (not in this repository):

```
python -I -X utf8 src/sync.py <sheet.xlsx> <modifiedTime>
python -I -X utf8 src/push_data.py --new-token     # prints one SQL line: run it in the Supabase project
python -I -X utf8 src/push_data.py --push
```

Signed-in members see a notice to reload when new sheet data arrives. Editors can also use **Pull from sheet** inside the planner with a downloaded `.xlsx`.

## Build

```
python -I src/build.py
```

Writes `docs/` (the website). Settings for the website (database address and its publishable key, which is meant to be public) are in `site.config.json`.
