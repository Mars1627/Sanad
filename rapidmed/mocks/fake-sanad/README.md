# Fake Sanad (owner: Marwan)

A stand-in for Sanad PHDMS, which speaks HL7 FHIR R4 (SAD Section 4.4). Every patient
in it is made up (C4). `docker compose up` starts it as `fake-sanad` on port 4002 inside
the Compose network; the engine reaches it at `SANAD_BASE_URL`.

What is here now:

- `GET /health`
- `GET /fhir/metadata` (a minimal CapabilityStatement)
- `GET /fhir/AllergyIntolerance?patient=P-1029` (a search Bundle)

What Feature 2 adds (see the work split):

- `Condition` and `MedicationStatement` searches, and more made-up patients.
- The rate limit of 60 requests in any 60 s, answering 429 above it (QAS-6).
- Switches for slow answers, refusals and being down (R-3), and a request log.

Run it on its own with `node server.ts` (Node 22.18 or later runs TypeScript files directly).
