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
| Vitals ingest | `modules/vitals` | Omar | Stub until Feature 3 | `POST /entries`, `GET /hospitals/{id}/incoming` |
| Notification | `modules/notification` | Omar | Live events work; command delivery is a stub | `GET /events`, `POST /ambulances/{id}/commands`, `GET /commands`, `GET /inbox`, `POST /commands/{id}/delivered`, `POST /commands/{id}/ack`, `PUT /devices/{id}/push-registration` |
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
