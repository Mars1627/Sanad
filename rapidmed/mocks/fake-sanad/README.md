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
  `client_assertion`. It checks that the assertion is signed with ML-DSA-65 by a key registered
  for the module (found by `kid`), that `iss` and `sub` are the module's client_id, `aud` is
  this token URL, `exp` is at most five minutes ahead, and that its `jti` was never used
  before. Then it answers an opaque token for five minutes:
  `{"access_token": "...", "token_type": "bearer", "expires_in": 300, "scope": "..."}`.
  Anything else gets 401 `{"error": "invalid_client", "error_description": "<why>"}`.
- Every `/fhir/...` request except `metadata` and `.well-known/smart-configuration` needs
  `Authorization: Bearer <token>`; without a valid one it answers 401 with an `OperationOutcome`.
- `GET /fhir/.well-known/smart-configuration` says where the token URL is and that only
  `private_key_jwt` with ML-DSA-65 is accepted.

The registered keys are a JWK Set file (`REGISTERED_KEYS_FILE`), as Sanad keeps them on the
module's record: at most two keys (the current one and, while rotating, the next), each with
`kty` "AKP", `alg` "ML-DSA-65", `kid` (the RFC 7638 thumbprint) and `pub`. In Compose the
engine writes its public key there at start, through the `sanad-registration` volume. In the
engine, `SanadSignIn.bearer()` gets and reuses the token
([`sanad-sign-in.ts`](../../apps/engine/src/adapters/sanad-client/sanad-sign-in.ts)).

## What is here now

- `GET /health`
- `GET /fhir/metadata` (a minimal CapabilityStatement)
- `GET /fhir/AllergyIntolerance?patient=P-1029` (a search Bundle; needs a token)

## What Feature 2 adds (see the work split)

- `Patient`, `Condition` and `MedicationStatement` reads, the batch call and more made-up patients.
- The rate limit of 60 requests in any 60 s, answering 429 above it (QAS-6).
- The summary's lease, as Sanad keeps it: the batch answer names the summary (`X-Summary-Id`)
  and when its lease ends (`X-Lease-Expires`, 5 minutes ahead); `POST /fhir/$renew` extends the
  lease or answers 410 (wipe it now), and `POST /fhir/$hand-over` ends it (ADR-005).
- Switches for slow answers, refusals and being down (R-3), and a request log.

## Settings

| Variable | What it is | Default |
| --- | --- | --- |
| `PORT` | Port to listen on; 0 picks a free one and prints it | `4002` |
| `CLIENT_ID` | RapidMed's client_id | `rapidmed-engine` |
| `TOKEN_URL` | This token URL as RapidMed sees it (the `aud` it must sign) | `http://localhost:<port>/oauth/token` |
| `REGISTERED_KEYS_FILE` | RapidMed's registered public keys (JWK Set) | `apps/engine/.keys/sanad-client.jwks.json`, the one `pnpm dev:engine` writes |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | If both are set: answer over TLS 1.3 with the hybrid X25519MLKEM768 or SecP256r1MLKEM768 key exchange only, as Sanad does | not set (plain HTTP inside Compose) |

Run it on its own with `pnpm dev:sanad` from the `rapidmed/` folder (or `node server.ts` here),
next to `pnpm dev:engine`: it then accepts the key the engine made on this computer. It needs
Node 24.7 or later for ML-DSA, and runs TypeScript files directly.
