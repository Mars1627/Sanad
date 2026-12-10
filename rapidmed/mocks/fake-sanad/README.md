# Fake Sanad (owner: Marwan; sign-in: Omar)

A stand-in for Sanad PHDMS, which speaks HL7 FHIR R4 (SAD Section 4.4). Every patient
in it is made up (C4). `docker compose up` starts it as `fake-sanad` on port 4002 inside
the Compose network; the engine reaches it at `SANAD_BASE_URL`.

## Sign-in, as Sanad does it

RapidMed signs in with SMART Backend Services: client credentials with a client assertion
(`private_key_jwt`, RFC 7523) signed with ML-DSA-65 (FIPS 204, JOSE `alg` "ML-DSA-65" from
RFC 9964). There is no shared secret.

- `POST /oauth/token` takes the form fields `grant_type=client_credentials`, `scope`,
  `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer` and
  `client_assertion`. It verifies the ML-DSA-65 signature against `REGISTERED_KEYS_FILE`
  and returns an opaque 5-minute Bearer token.
- Every `/fhir` or `/fhir/...` request (except `metadata` and `.well-known/smart-configuration`)
  needs `Authorization: Bearer <token>`; without a valid one it answers `401` with an
  `OperationOutcome`.
- `GET /fhir/.well-known/smart-configuration` advertises the token URL and `ML-DSA-65` support.

## Required headers on FHIR data calls

- `X-Acting-User`: ID of the paramedic or user requesting the summary (required → `400` if missing).
- `X-Purpose-Of-Use`: must be `ETREAT` (`400` otherwise).
- `X-Access-Basis`: `consent` or `break-glass`. When `break-glass`, `X-Access-Reason` is required (`400` if missing).
- `X-Access-Reason`: the crew's reason, percent-encoded UTF-8 (a header holds only Latin-1, and
  reasons may be in Arabic). The request log shows it decoded.

## FHIR routes & rate limit

- `GET /fhir/Patient/{id}` (`404` if unknown)
- `GET /fhir/AllergyIntolerance?patient={id}` (searchset Bundle)
- `GET /fhir/Condition?patient={id}` (searchset Bundle)
- `GET /fhir/MedicationStatement?patient={id}` (searchset Bundle)
- `POST /fhir` — FHIR `Bundle` (`type: "batch"`) returning `type: "batch-response"`, counted as **1** call against the rate limit.
- **Rate limit (QAS-6):** max **60** `/fhir` calls in any rolling **60 s** window (configurable via `RATE_LIMIT`). The 61st call receives `429` with `Retry-After` and an `OperationOutcome` (`throttled`).

## Synthetic patients (`patients.ts`)

8 made-up patients (`P-1029` through `P-1036`), including:
- `P-1029` — Penicillin allergy, Asthma, Salbutamol
- `P-1030` — Sulfa/Latex allergies, Atrial fibrillation, **Warfarin 5mg**
- `P-1031` — Known patient with nothing on record

## Admin switches & log (tests and demos)

| Request | What it does |
| --- | --- |
| `POST /admin/mode` with `{"mode": "normal"}` | Normal answers |
| `POST /admin/mode` with `{"mode": "slow", "delay_ms": 3000}` | Delays every `/fhir` answer by `delay_ms` (triggers the engine's 2 s timeout) |
| `POST /admin/mode` with `{"mode": "refuse"}` | Answers `503` immediately on `/fhir` calls |
| `POST /admin/mode` with `{"mode": "down"}` | Drops the TCP connection immediately on `/fhir` calls |
| `POST /admin/mode` with `{"mode": "partial"}` | `MedicationStatement` fails with `500` while allergies & conditions succeed |
| `GET /admin/log` | Returns the current mode and every `/fhir` request logged (timestamp, path, status, headers) |
| `DELETE /admin/log` | Clears the request log and resets the rolling rate-limit window |

## Not built yet

Sanad's lease on a kept summary (`X-Summary-Id`, `X-Lease-Expires`, `POST /fhir/$renew`,
`POST /fhir/$hand-over`, ADR-005). The engine keeps no copy of a summary, so it has no lease to
renew or end; both come with the encrypted episode cache.

## Settings

| Variable | What it is | Default |
| --- | --- | --- |
| `PORT` | Port to listen on; `0` picks a free one and prints it | `4002` |
| `CLIENT_ID` | RapidMed's `client_id` | `rapidmed-engine` |
| `TOKEN_URL` | This token URL as RapidMed sees it (the `aud` it must sign) | `http://localhost:<port>/oauth/token` |
| `REGISTERED_KEYS_FILE` | RapidMed's registered public keys (JWK Set) | `apps/engine/.keys/sanad-client.jwks.json` |
| `RATE_LIMIT` | Max `/fhir` calls per 60 s window | `60` |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | Optional TLS 1.3 hybrid ML-KEM server cert/key | not set |

Run it on its own with `pnpm dev:sanad` from `rapidmed/` (or `node server.ts` here). Requires Node.js 24.7+.
