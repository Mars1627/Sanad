# RapidMed prototype

RapidMed helps an ambulance crew choose a hospital, hold a bed there and send the patient's
vital signs ahead, even with no signal, so the hospital knows who is coming. This folder
holds the working prototype for CSE4203 Milestone 3. The design it follows is the
Software Architecture Document in [`docs/milestone-2`](docs/milestone-2).

## Start everything

You need Docker Desktop (or Docker Engine with Compose v2). Then:

```bash
cd rapidmed
docker compose up --build
```

The first build takes a few minutes. When the log says `RapidMed engine is listening`, open:

| What | Address | Sign in as |
| --- | --- | --- |
| Paramedic app (installable, works offline) | http://localhost:8080 | `paramedic1`, `paramedic2`, `paramedic3` |
| Hospital portal | http://localhost:8081 | `coordinator1`, `coordinator2`, `supervisor1` |
| Engine health check | http://localhost:8080/api/v1/health | nobody |

Every demo account uses the password `rapidmed-demo`. The data is made up (constraint C4).
The paramedic app works only on `localhost` or over HTTPS: browsers allow its encryption and
offline mode nowhere else. To try it on a real tablet, put the stack behind a domain name and
Caddy adds HTTPS by itself (see the [`Caddyfile`](Caddyfile)).

| Account | Role | Belongs to |
| --- | --- | --- |
| `paramedic1`, `paramedic2` | Paramedic | Ambulance `amb-01` (two crew members on one tablet) |
| `paramedic3` | Paramedic | Ambulance `amb-02` |
| `coordinator1` | Hospital coordinator | Hospital 1 (`h-01`) |
| `coordinator2` | Hospital coordinator | Hospital 2 (`h-02`) |
| `supervisor1` | Dispatch supervisor | Every hospital |

Stop with `Ctrl+C`. To start again with an empty database, run `docker compose down -v`.
If a port is already taken on your computer, copy `.env.example` to `.env` and change it there.

What runs (all from one [`Dockerfile`](Dockerfile) and [`docker-compose.yml`](docker-compose.yml)):

| Service | What it is |
| --- | --- |
| `web` | Caddy: serves both web apps and passes `/api` and `/events` to the engine |
| `engine` | The dispatch and routing engine (NestJS), one process with every module |
| `db` | PostgreSQL 17, one schema per module |
| `fake-maps` | Stand-in for the Google Routes API ([README](mocks/fake-maps/README.md)) |
| `fake-sanad` | Stand-in for Sanad's FHIR API ([README](mocks/fake-sanad/README.md)) |

## Work on the code

You need Node 24 and pnpm 10 (`npm install -g pnpm@10.28.0`).

```bash
pnpm install                 # also builds packages/contracts
docker compose up -d db      # only the database, on localhost:5433
pnpm dev:engine              # engine on http://localhost:3000, restarts on save
pnpm dev:app                 # paramedic app on http://localhost:5173
pnpm dev:portal              # portal on http://localhost:5174
```

The two web apps pass `/api` (and `/events`) to the engine on port 3000, so each app talks
to one address, as it does behind Caddy.

## Tests

```bash
pnpm test        # unit tests in every package, no database needed
pnpm typecheck   # TypeScript checks, tests included

# API tests: the real engine against PostgreSQL. Each test file makes its own
# empty database and drops it afterwards.
docker compose up -d db
DATABASE_URL=postgres://rapidmed:rapidmed@localhost:5433/rapidmed pnpm test:e2e
```

GitHub runs all of these on every pull request ([`.github/workflows/rapidmed.yml`](../.github/workflows/rapidmed.yml)).
Put unit tests beside the file they test (`thing.spec.ts`) and API tests in `apps/engine/test/`.

One more check runs in real browsers against the running stack (not in CI). It records vital
signs with and without a signal, closes the app, opens it again offline, and checks that the
portal shows every reading after the signal returns:

```bash
docker compose up --build              # in another terminal
pnpm exec playwright install chromium  # once
pnpm check:offline-vitals              # screenshots go to e2e/screenshots/
```

## How the code is laid out

```text
rapidmed/
  apps/engine/              the engine (NestJS)
    src/platform/           settings, database, migrations, error format
    src/modules/<module>/   one folder per SAD module, each with its own index.ts and sql/
    src/adapters/<adapter>/ the only code that calls services outside RapidMed
    test/                   API tests against a real database
  apps/paramedic-app/       paramedic app (React, Vite, offline first)
  apps/portal/              hospital portal (React, Vite)
  packages/contracts/       every request, response and event shape (zod), used by all three apps
  mocks/fake-maps/          fake Google Routes API
  mocks/fake-sanad/         fake Sanad FHIR API
  docs/                     Milestone 1 and 2 documents and diagrams
```

Each SAD component has one folder (SAD Tables 7 and 12). Every stub file says at the top
what will replace it.

| Component | Folder | Owner | State now | Endpoints |
| --- | --- | --- | --- | --- |
| API and access control | `modules/access` | Omar | Working: sign-in for three roles, role checks, health | `POST /auth/login`, `POST /auth/logout`, `GET /health`, `POST /devices/{id}/revoke` (stub) |
| Vitals ingest | `modules/vitals` | Omar | Working (Feature 3): stores each entry once, in order; builds the incoming list | `POST /entries`, `GET /hospitals/{id}/incoming` |
| Notification | `modules/notification` | Omar | Working: outbox table, relay and live events; command delivery is a stub | `GET /events`, `POST /ambulances/{id}/commands`, `GET /commands`, `GET /inbox`, `POST /commands/{id}/delivered`, `POST /commands/{id}/ack`, `PUT /devices/{id}/push-registration` |
| Ranking | `modules/ranking` | Ziad | Stub: closest three by straight line | `POST /destinations` |
| Reservation | `modules/reservation` | Ziad | Stub: kept in memory | `POST /reservations`, `POST /reservations/{id}/release`, `GET /hospitals`, `GET` and `PUT /hospitals/{id}/capacity` |
| Break-glass and audit | `modules/breakglass-audit` | Marwan | Stub | `POST /summaries/consent`, `POST /summaries/break-glass`, `GET /audit/records` |
| Fleet tracking | `modules/fleet` | After Milestone 3 | Stub | `POST /ambulances/{id}/positions`, `GET /ambulances` |
| Routing adapter | `adapters/routing` | Ziad | Stub: straight-line estimate | `TravelTimePort` |
| Sanad client | `adapters/sanad-client` | Marwan | Stub: fixed summary | `PatientSummaryPort` |
| FCM adapter | `adapters/fcm` | After Milestone 3 (US-11) | Stub: writes to the log | `PushPort` |

All endpoints start with `/api/v1`, except the live event stream `/events`.

## Rules that keep our parts fitting together

1. **Modules meet only at `index.ts`.** Import another module only from its `index.ts`, never
   a file beside it, and never read its tables. Ask for what you need through the API object
   its `index.ts` exports (for example `ReservationApi.whoIsComing`).
2. **One schema per module.** A module's tables live in its own PostgreSQL schema, created by
   the numbered files in its `sql/` folder (`0001_...sql`, `0002_...sql`). The engine runs new
   files at start, once each, in order. Never change a file that is already on `main`; add the
   next number instead.
3. **Only adapters leave RapidMed.** Calls to maps, Sanad or FCM go through a port interface in
   `src/adapters`, so a module never knows which service answers.
4. **Shapes live in `packages/contracts`.** Change a request or response there first; the
   engine and both apps use the same file, so a mismatch fails the build.
5. **One `incident_id` per case.** The tablet makes it when the case opens, and every entry,
   reservation and audit record for that case carries it.
6. **Live events carry IDs only, never patient data** (constraint C8). Event types are listed in
   `packages/contracts/src/events.ts`.
7. **Errors use one format** (RFC 9457 problem details with a `code` from `ErrorCode`). Throw
   `ProblemException`; the filter adds the `request_id`.
8. **Every endpoint needs sign-in** unless it is marked `@Public()`. Add `@Roles(...)` with the
   roles from SAD Table 10, and `canSeeHospital(user, id)` for a hospital in the path.
9. **Small pull requests to `main`, every day**, with tests, and CI green before merging.

## Feature 3: offline vital signs and the incoming list

US-02, US-07, ASR-2, QAS-1, ADR-003. Owner: Omar.

```text
 tablet (paramedic app)                    engine                                portal
 ─────────────────────                     ──────                                ──────
 save entry, sealed, numbered  ──POST /entries (batch, in order)──▶  store new entries,
 (IndexedDB, per-user key)     ◀────────── ack_seq ──────────────    skip stored ones,
                                                                     write incident.changed
                                                                     to notify.outbox_event
                                                                     (same transaction)
                                                    outbox relay ──── SSE /events ────▶  reload
                                                                                         GET /hospitals/{id}/incoming
```

- **Save before confirm.** The app says "Saved" only after the entry is in the tablet's
  database, sealed with that crew member's key. Losing the signal, closing the app or a flat
  battery after that loses nothing.
- **In order, exactly once.** Entries are numbered 1, 2, 3 ... per crew member per tablet. The
  app sends the oldest first, in batches of up to 100. The engine stores a batch in one
  transaction and answers `ack_seq`; anything it already has is skipped, so resending is safe.
- **Per person, per tablet.** Two crew members on one tablet have separate keys, separate
  numbering and separate entries (US-01, R-11).
- **Offline sign-in.** The first sign-in on a tablet needs a signal. After that the same
  password unlocks the tablet with no signal, for 12 hours after the last sign-in with a signal.
- **Live portal.** Each stored batch writes one `incident.changed` event (an ID only) in the same
  transaction. The relay pushes it to the portal, which reloads its incoming list.

Tests: `apps/paramedic-app/src/lib/sync.test.ts` runs QAS-1 as a test (500 entries, 20 outages,
lost answers, 5 forced closures: every entry arrives once, in order); `apps/engine/test/offline-vitals.e2e-spec.ts`
checks the engine against PostgreSQL; `pnpm check:offline-vitals` runs the whole thing in real browsers.

## Design changes since the SAD (for Milestone 3, section 4)

| # | Change | Why |
| --- | --- | --- |
| 1 | `POST /auth/logout` added (not in Table 10) | Clears the portal's events cookie at sign-out. |
| 2 | A paramedic account belongs to one ambulance (`user_account.ambulance_id`) | The engine knows which ambulance sent each entry and reservation. |
| 3 | The events cookie is set only for coordinators and the supervisor | The paramedic app does not use `/events`. |
| 4 | New live event `incident.changed` (an ID only) | The portal reloads when new readings arrive for a patient on its list. |
| 5 | New table `ingest.device_stream` (ack_seq per tablet and person) | Makes R-11's mitigation concrete: per-person numbering. |
| 6 | `notify.outbox_event` has a `data` column (IDs only, checked against the contracts) | The portal needs the hospital and incident IDs to decide whether to reload. |
| 7 | Offline unlock uses the password, not a PIN (O-3) | Anyone holding a lost tablet could try every 4 or 6 digit PIN against the stored key in minutes. |
| 8 | A tablet the engine has never seen starts at its first entry; a gap is logged and skipped | A restored or reset server must never stop a tablet for good. |
| 9 | While the screen is locked, saved entries keep sending | Readings reach the hospital even if nobody touches the tablet; the key leaves memory at sign-out or when the app closes. |
| 10 | Sign-out with nothing waiting deletes the person's key and data from the tablet; with entries waiting, they stay locked there | R-11's warning, plus nothing is lost. |
| 11 | Sent entries stay on the tablet as the case history until 24 hours after handover | R-5's 24-hour purge, applied to cases as well as to the summary cache. |
| 12 | `BreakglassAuditApi.recordOfflineRead` takes the ingest transaction | The audit record of a summary read offline is stored exactly when its entry is acknowledged. |
