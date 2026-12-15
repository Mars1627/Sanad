# RapidMed prototype

RapidMed helps an ambulance crew choose a hospital, hold a bed there and send the patient's
vital signs ahead, even with no signal, so the hospital knows who is coming. This folder
holds the working prototype for CSE4203 Milestone 3. The design it follows is the
Software Architecture Document in [`docs/milestone-2`](docs/milestone-2). The Milestone 3 report
is in [`docs/milestone-3`](docs/milestone-3) and the Milestone 4 evaluation in
[`docs/milestone-4`](docs/milestone-4).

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
| Hospital portal | http://localhost:8081 | `coordinator1` to `coordinator4`, `supervisor1` |
| Engine health check | http://localhost:8080/api/v1/health | nobody |

Every demo account uses the password `rapidmed-demo`. The data is made up (constraint C4).
The paramedic app works only on `localhost` or over HTTPS: browsers allow its encryption and
offline mode nowhere else. To try it on a real tablet, put the stack behind a domain name and
Caddy adds HTTPS by itself, as the SAD sets it: TLS 1.3 with the hybrid X25519MLKEM768 key
exchange (see the [`Caddyfile`](Caddyfile)).

| Account | Role | Belongs to |
| --- | --- | --- |
| `paramedic1`, `paramedic2` | Paramedic | Ambulance `amb-01` (two crew members on one tablet) |
| `paramedic3` | Paramedic | Ambulance `amb-02` |
| `coordinator1` | Hospital coordinator | Hospital 1 (`h-01`), Alexandria |
| `coordinator2` | Hospital coordinator | Hospital 2 (`h-02`), Alexandria |
| `coordinator3` | Hospital coordinator | Hospital 26 (`h-26`), Cairo |
| `coordinator4` | Hospital coordinator | Hospital 27 (`h-27`), Cairo |
| `supervisor1` | Dispatch supervisor | Every hospital |

The 50 demo hospitals are made up: Hospital 1 to 25 around Alexandria and Hospital 26 to 50
around Cairo. Google (or the fake maps) only gives the driving times; the hospitals come from
this list, so the app offers the ones near where the device is. The four coordinators' hospitals
are in the top three from each city's middle (downtown Alexandria, Tahrir Square in Cairo).

Stop with `Ctrl+C`. To start again with an empty database, run `docker compose down -v`.
If a port is already taken on your computer, copy `.env.example` to `.env` and change it there.
Travel times come from the fake maps service unless `.env` holds a Google key (see
[Real Google maps](#real-google-maps)).

What runs (all from one [`Dockerfile`](Dockerfile) and [`docker-compose.yml`](docker-compose.yml)):

| Service | What it is |
| --- | --- |
| `web` | Caddy: serves both web apps and passes `/api` and `/events` to the engine |
| `engine` | The dispatch and routing engine (NestJS), one process with every module |
| `db` | PostgreSQL 17, one schema per module |
| `fake-maps` | Stand-in for the Google Routes API, used when no Google key is set ([README](mocks/fake-maps/README.md)) |
| `fake-sanad` | Stand-in for Sanad's FHIR API and its sign-in ([README](mocks/fake-sanad/README.md)) |

### On Windows without Docker: RapidMed.exe

`RapidMed.exe` runs the same parts on one Windows 10 or 11 PC with nothing to install. Unzip
`RapidMed-Windows.zip`, double-click `RapidMed.exe`, and it opens both apps in the browser at the
same addresses as above. The first time, it asks for a Google Maps key (Enter uses the fake
maps), checks it with Google and keeps it for that Windows user only, in
`%LOCALAPPDATA%\RapidMed\rapidmed.env`, never in the folder or in git. Data and logs stay in
the same place. Its own [`README.txt`](windows/README.txt) is the user guide.

Inside, `RapidMed.exe` is Node.js with [`windows/launcher.cjs`](windows/launcher.cjs) built in (a
single executable application). It starts PostgreSQL 17, fake Sanad, the fake maps (only without
a key) and the engine, each on `127.0.0.1` only, restarts the engine if it stops (as Compose
does), and serves both apps in place of Caddy, passing `/api` and `/events` to the engine.
`pnpm build:windows` makes the zip on Linux or WSL ([`windows/build.sh`](windows/build.sh));
`TARGET=linux pnpm build:windows` makes the same launcher for Linux, which is how it is tested.

## Work on the code

You need Node 24 (24.7 or later, for ML-DSA in the sign-in to Sanad) and pnpm 10
(`npm install -g pnpm@10.28.0`).

```bash
pnpm install                 # also builds packages/contracts
docker compose up -d db      # only the database, on localhost:5433
pnpm dev:engine              # engine on http://localhost:3000, restarts on save
pnpm dev:app                 # paramedic app on http://localhost:5173
pnpm dev:portal              # portal on http://localhost:5174
pnpm dev:sanad               # fake Sanad on http://localhost:4002, accepting this engine's key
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

```bash
pnpm check:boundaries   # rules 1 and 3 below: modules meet only at index.ts (dependency-cruiser)
```

GitHub runs all of these on every pull request ([`.github/workflows/rapidmed.yml`](../.github/workflows/rapidmed.yml)).
Put unit tests beside the file they test (`thing.spec.ts`) and API tests in `apps/engine/test/`.
The API tests for QAS-2, QAS-3 and QAS-4 print what they measured; add `--reporter=verbose`
to see it, for example `pnpm --filter @rapidmed/engine test:e2e --reporter=verbose`.
The tests of the sign-in to Sanad need ML-DSA (Node 24.7 or later); on an older Node they are
skipped, and CI runs them.

One more check runs in real browsers against the running stack (not in CI). It records vital
signs with and without a signal, closes the app, opens it again offline, and checks that the
portal shows every reading after the signal returns:

```bash
docker compose up --build              # in another terminal
pnpm exec playwright install chromium  # once
pnpm check:offline-vitals              # screenshots go to e2e/screenshots/
```

Against the same running stack, `pnpm check:sanad-limit` runs QAS-6: 50 calls to fake Sanad with
no token (all refused), then 90 consent reads through the engine, and checks that Sanad never sees
more than 60 calls in any 60 s, never answers 429, and that 57 of the first 60 reads take under 3 s
(it takes about 65 s).

`pnpm check:walkthrough` takes one case through every feature in 13 steps against the running stack
(or `RapidMed.exe`), with no browser: sign-in, an offline-style case with a resend, the top 3
hospitals, a bed hold and its retry, the portal's incoming list, consent and break-glass reads,
the audit log, Sanad partly down and too slow, the maps down (skipped when the engine uses
Google), and the handover.

`pnpm check:latency` times 40 rankings (QAS-3) and 50 break-glass reads (QAS-5) on the running
stack and prints the 50th, 95th and 99th percentiles and how many rankings were live. With Google
each ranking costs up to 8 route requests, so a project with a quota of 100 a day runs out after
about 12 rankings; the rest are answered as estimates.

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
  docs/                     Milestone 1 to 4 documents and diagrams
```

Each SAD component has one folder (SAD Tables 7 and 12). Every stub file says at the top
what will replace it.

| Component | Folder | Owner | State now | Endpoints |
| --- | --- | --- | --- | --- |
| API and access control | `modules/access` | Omar | Working: sign-in for three roles, role checks, health | `POST /auth/login`, `POST /auth/logout`, `GET /health`, `POST /devices/{id}/revoke` (stub) |
| Vitals ingest | `modules/vitals` | Omar | Working (Feature 3): stores each entry once, in order; builds the incoming list | `POST /entries`, `GET /hospitals/{id}/incoming` |
| Notification | `modules/notification` | Omar | Working: outbox table, relay and live events; command delivery is a stub | `GET /events`, `POST /ambulances/{id}/commands`, `GET /commands`, `GET /inbox`, `POST /commands/{id}/delivered`, `POST /commands/{id}/ack`, `PUT /devices/{id}/push-registration` |
| Ranking | `modules/ranking` | Omar | Working (Feature 1): nearest 8, live or estimated travel times, top three | `POST /destinations` |
| Reservation | `modules/reservation` | Omar | Working (Feature 1): atomic holds with idempotency keys, expiry, coordinator beds | `POST /reservations`, `POST /reservations/{id}/release`, `GET /hospitals`, `GET` and `PUT /hospitals/{id}/capacity` |
| Break-glass and audit | `modules/breakglass-audit` | Marwan | Working (Feature 2): reason check, hash-chained append-only audit written first, fail closed, supervisor review | `POST /summaries/consent`, `POST /summaries/break-glass`, `GET /audit/records` |
| Fleet tracking | `modules/fleet` | After Milestone 3 | Stub | `POST /ambulances/{id}/positions`, `GET /ambulances` |
| Routing adapter | `adapters/routing` | Omar | Working (Feature 1): Google Routes (route matrix or computeRoutes) or the fake, with time-out, breaker, cache, quota and fallback | `TravelTimePort` |
| Sanad client | `adapters/sanad-client` | Marwan (sign-in: Omar) | Working (Feature 2): one FHIR batch per summary behind the 60/60 s limiter with 3 break-glass slots, 2 s time-out, ML-DSA-65 sign-in; keeps no copy, so the handover wipe has nothing to remove | `PatientSummaryPort` |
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
10. **Keys and secrets never go in git.** The engine makes its ML-DSA-65 key for Sanad at first
    start, in `apps/engine/.keys/` (in Docker, the `engine-keys` volume), and writes only the
    public key out for registration. Every TLS connection the engine opens uses TLS 1.3 with a
    hybrid ML-KEM key exchange by itself ([`tls-policy.ts`](apps/engine/src/platform/tls-policy.ts)).

## Feature 1: choose a hospital and hold a bed

US-03, US-05, US-06, ASR-1, ASR-4, QAS-2, QAS-3, QAS-4, ADR-002, ADR-004. Owner: Omar (it was Ziad's part
until 3 December).

```text
 paramedic app                    engine                                          maps (fake or Google)
 ─────────────                    ──────                                          ─────────────────────
 Find hospitals ──POST /destinations──▶ Ranking: hospitals with a free bed (Reservation),
                                          nearest 8 in a straight line ──▶ Routing adapter ──route matrix──▶
                                                                            1 km cell, 5/30 min cache,
                                          top three, "estimated" if  ◀───  1.5 s time-out, breaker, quota,
                ◀──────── 200 ───────────  any time is an estimate          straight-line fallback
 Hold a bed ──POST /reservations (Idempotency-Key)──▶ Reservation, one transaction:
                                          store the key ─ take a bed (held < available) ─ outbox event
                ◀── 201, or 409 NO_BED with the next-best hospital (cached times only)
                                                                   portal ◀── SSE ── reservation.changed
```

- **One bed, one crew.** A hold is one transaction: the request is stored under its
  Idempotency-Key (unique), then `UPDATE bed_capacity SET held = held + 1 WHERE held < available`.
  Two crews asking for the last bed at once: the second waits for the first's row lock, then
  finds no bed and gets `409 NO_BED` with the next-best hospital. A retry with the same key gets
  the first answer again, so a lost answer never holds a second bed (ADR-002).
- **A ranking always comes back.** The engine sends the maps provider only the middle of the
  crew's 1 km cell and the nearest 8 hospitals. With no answer in 1.5 s it uses a cached time up
  to 30 minutes old, else a straight-line estimate, and marks the list "estimated". Three
  failures in a row open the circuit breaker: requests then skip the provider entirely, and one
  probe every 30 s closes it again (ADR-004). The engine log names the reason for every
  estimate (no answer in time, refused, quota used up).
- **From where the crew is.** The app ranks from the device's own position and shows how
  precise it is. If the browser gives none (location blocked or off, no answer in 15 s, or a page
  opened over plain `http://` from another device), the app says why and lets the crew rank from a
  demo point in Cairo or Alexandria; it never puts one in by itself.
- **Within the free plan.** The adapter counts route-matrix elements per month in
  `routing.route_quota` and stops calling past 90% of `ROUTES_MONTHLY_ELEMENTS` (C5).
- **Holds end.** A hold lasts until the expected arrival plus 30 minutes, then the engine releases
  it and tells the hospital. The crew can also give the bed back from the app.
- **The hospital's beds.** The coordinator sets available beds by type on the portal; held and
  free beds update live. If available drops below held, the portal warns (R-9).

Try the outage (QAS-2) on the running stack: `curl -X POST localhost:4001/control -d '{"mode":"slow"}'`,
find hospitals in the app (times say "estimate"), then `-d '{"mode":"up"}'`: within about 30 s
the times are live again. `curl localhost:4001/stats` shows how many calls the maps service got.

Tests: `apps/engine/test/beds-and-holds.e2e-spec.ts` races two crews and a retry for the last bed
1,000 times (QAS-4: 0 double holds, 0 extra holds); `apps/engine/test/routing-outage.e2e-spec.ts`
runs QAS-3 (200 requests, maps answering in 300 ms) and QAS-2 (outage and recovery) with the fake
maps service as its own process; unit tests cover the breaker, cache, cells, quota and ranking rules.

### Real Google maps

The engine asks the Google Routes API for travel times with live traffic when `rapidmed/.env`
(never committed: `.env` is in `.gitignore`) holds:

```bash
ROUTES_BASE_URL=https://routes.googleapis.com
ROUTES_API_KEY=<your Google Maps key>
ROUTES_METHOD=routes
```

`ROUTES_METHOD=routes` asks Google's `computeRoutes` once per hospital (up to 8, sent together
under the same 1.5 s time-out), for a key that has the Routes API but not its route matrix, as
ours does. Each hospital's answer counts on its own: a late or refused one gets an estimate, and
the others stay live. With the route matrix enabled on the key, `ROUTES_METHOD=matrix` asks once for all 8.
Either way each hospital is one billed element and counts against the monthly quota, and the
breaker, cache and straight-line fallback work as above. Keep the key out of git, screenshots and
documents, and restrict it in the Google Cloud console to the Routes API. The tests keep using
the fake maps service, because the outage tests have to switch the maps off on purpose.

Once a bed is held, the app's hospital card links to driving directions in Google Maps.

## Feature 2: patient history and break-glass

US-04, US-13, ASR-3, ASR-5, QAS-5, QAS-6, ADR-005, ADR-006. Owner: Marwan.

```text
 paramedic app                 engine                                                fake Sanad
 ─────────────                 ──────                                                ──────────
 Patient consented ──POST /summaries/consent──▶ Break-glass and audit:
 Break-glass + reason ─POST /summaries/break-glass─▶ reason missing? 400 REASON_MISSING
                                  audit record committed first (hash chain, append-only);
                                  cannot write it? 503 AUDIT_UNAVAILABLE, Sanad never asked
                                  ──▶ Sanad client: limiter (57 consent / 60 break-glass in
                                      any 60 s), sign-in token ──── POST /fhir (one batch) ──▶
                ◀──── summary ────  allergies, conditions, medications ◀─ batch-response ─
 portal (supervisor) ── GET /audit/records ──▶ newest first, break-glass flagged
```

- **Audit first, or nothing.** Every summary read, consented or not, writes one record in
  `audit.access_record` in its own transaction before Sanad is asked. If that write fails, the
  crew gets `503 AUDIT_UNAVAILABLE` and Sanad gets no call (ADR-006). Break-glass records are
  flagged for the supervisor's review.
- **Uneditable.** Triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` on the audit table, and each
  record holds the SHA-256 of itself and the record before it, so an edit made around the
  triggers breaks the chain (`verifyChain` finds where).
- **A reason, always.** Break-glass without a reason, or with a blank one, is refused with
  `400 REASON_MISSING` before anything is stored. The reason reaches Sanad in `X-Access-Reason`,
  percent-encoded, so a reason in Arabic travels whole.
- **Within Sanad's limit.** One FHIR batch (Patient, AllergyIntolerance, Condition,
  MedicationStatement) is one call. Routine reads may use 57 of the 60 calls Sanad allows in
  any 60 s; break-glass may use all 60 and goes ahead of waiting routine reads. A read waits at
  most 61 s, then gets `503 SANAD_UNAVAILABLE` with `Retry-After` (QAS-6).
- **When Sanad is slow or down.** Each call gives up after 2 s; a Sanad answer with one part
  missing still shows the rest and names the missing part.
- **Nothing kept.** The app shows the summary only while the case screen is open and stores
  no copy; the engine keeps none either, so the handover wipe (change 12) has nothing to remove.
- **Supervisor review.** `supervisor1` sees the access log on the portal, newest first, break-glass
  only by default.

Try it: in the paramedic app, open a case, save the Sanad patient ID `P-1029` (or `P-1030` to
`P-1036`, all made up), then tap "Patient consented" or "Break-glass". Fake Sanad's switches
(`curl -X POST localhost:4002/admin/mode -d '{"mode":"slow"}'`, also `refuse`, `down`, `partial`,
`normal`) and its request log (`curl localhost:4002/admin/log`) are in its
[README](mocks/fake-sanad/README.md).

Tests: `apps/engine/test/breakglass.e2e-spec.ts` runs QAS-5 against PostgreSQL (200 break-glass reads
with every record chained, 50 without a reason all refused with no record, 20 edit and delete
attempts all refused, fail closed with no Sanad call, offline reads in the same chain, the
supervisor's month in under a minute); unit tests cover the limiter, the hash chain, the FHIR
mapping and the order audit-then-Sanad; `pnpm check:sanad-limit` runs QAS-6 on the running stack.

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
| 11 | Sent entries stay on the tablet as the case history until 24 hours after handover | R-5's 24-hour purge, applied to cases. A patient summary is not part of the history: it is wiped at handover (ADR-005). |
| 12 | `BreakglassAuditApi.recordOfflineRead` and `caseHandedOver` take the ingest transaction | The audit record of a summary read offline, and the wipe of a handed-over case's summary, are stored exactly when their entry is acknowledged. |
| 13 | `POST /reservations` takes an optional `location` | Gives the hospital an arrival time and the crew a next-best hospital on 409; without it the engine uses the case's last `POST /destinations`. |
| 14 | `TravelTimePort` has a `cacheOnly` option | Arrival times and the 409 next-best never wait for the maps provider (Dynamic view 2: "cached travel times"). |
| 15 | Reservation defines `DestinationAdvisor`; Ranking registers itself with `ReservationApi.useAdvisor` | The 409 answer needs Ranking, but Ranking already uses Reservation: this keeps the modules free of a cycle. |
| 16 | Holds expire at the expected arrival plus 30 minutes (`HOLD_GRACE_MS`), checked every 30 s | US-09 and R-9's lease expiry, planned for after Milestone 3, brought forward: a bed is never held forever. |
| 17 | A hold can be released by the same crew member or ambulance only (403 otherwise) | Another crew cannot free a bed someone is driving to. |
| 18 | `reservation.reservation` keeps `requested_by`, `ambulance_id`, `eta`, `eta_estimated`; `outcome` is `reserved` or `no_bed` | The incoming list's arrival time, the release check, and the stored "no bed" outcome of ADR-002. |
| 19 | `route_quota` keeps the count; the plan size and the 90% share are settings (`ROUTES_MONTHLY_ELEMENTS`, `ROUTES_QUOTA_SHARE`) | Changing the plan needs no migration. |
| 20 | A cached time up to 5 minutes old counts as live (not "estimated"); 5 to 30 minutes old is an estimate | ADR-004 (b) and (e) read together. |
| 21 | Ranking order: whole minutes of travel, then more free beds, then exact seconds | Prefers the hospital less likely to be full when two are about as far. |
| 22 | 25 demo hospitals are added at start (`SEED_DEMO_ACCOUNTS`) | QAS-3 is measured with 25 hospitals. |
| 23 | The portal opens one live stream per page, shared by its panels | The incoming list and the beds panel would otherwise open two `/events` connections. |
| 24 | The audit table is append-only through triggers that refuse `UPDATE`, `DELETE` and `TRUNCATE`, with a SHA-256 hash chain (`seq`, `prev_hash`, `hash`) | The SAD names an insert-only database role; the prototype runs as one role, so triggers enforce it and the chain shows an edit made around them. |
| 25 | Audit writers queue on one advisory lock (`pg_advisory_xact_lock`) | Two reads at once can never take the same `seq` or the same previous hash. |
| 26 | The engine and the app keep no copy of a summary; every read asks Sanad | No episode cache was built for Milestone 3, so there is no lease to renew; the handover hook (change 12) stays for when the cache comes. |
| 27 | One FHIR batch per summary (Patient, AllergyIntolerance, Condition, MedicationStatement), counted as one call | Sanad's rate contract counts a batch as one; a missing part is named in `missing`. |
| 28 | The limiter's window is 60.25 s against Sanad's 60 s, and a waiting read gives up after 61 s with `503 SANAD_UNAVAILABLE` and `Retry-After` | Clock and transit jitter never push a 61st call into Sanad's window; a full queue is 503, not 429 (Section 4). |
| 29 | The break-glass reason is checked before the request schema | A missing or blank reason always answers `400 REASON_MISSING`, as QAS-5 counts it. |
| 30 | An offline break-glass read reported without a reason is stored as "No reason sent by the tablet" and flagged | The outbox entry's reason is optional, but the audit table needs one for break-glass. |
| 31 | `X-Access-Reason` is sent percent-encoded (UTF-8) | A header holds only Latin-1, and reasons may be in Arabic. |
| 32 | `ROUTES_METHOD=routes`: one Google `computeRoutes` call per hospital, sent together | Our Google key has the Routes API but not its route matrix; billing per hospital is the same. |
| 33 | Ranked hospitals carry their position, and the app links to Google Maps directions | The crew gets directions to the held bed. |
| 34 | A second way to run it: `RapidMed.exe` on one Windows PC, with its own PostgreSQL, every part on `127.0.0.1` (`HOST`), and the launcher serving the apps in place of Caddy | The deployment view uses Docker Compose; the prototype must also run on a PC without Docker. The Google key is asked for there and kept per Windows user, never shipped. |
| 35 | 25 more demo hospitals around Cairo (`h-26` to `h-50`), with `coordinator3` and `coordinator4` | The maps provider gives only driving times; with hospitals in Alexandria alone, a crew in Cairo was always offered the same Alexandria hospitals. |
| 36 | The app shows where a ranking was made from; with no position it says why and the crew chooses a demo point | The app used to put a fixed point in downtown Alexandria in place of a missing position without saying so, so rankings seemed to ignore the crew's location. |
| 37 | With `computeRoutes`, each hospital's answer is kept on its own; only a call where no hospital answered counts for the breaker, and every failure is logged with its reason | One late answer out of 8 used to turn the whole list into estimates. |
