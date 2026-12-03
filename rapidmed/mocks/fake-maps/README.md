# Fake maps service (owner: Ziad)

A stand-in for the Google Routes API, so we can test ranking without a Google key and
switch the service off on purpose (QAS-2). `docker compose up` starts it as `fake-maps`
on port 4001 inside the Compose network; the engine reaches it at `ROUTES_BASE_URL`.

What is here now:

- `GET /health`
- `POST /distanceMatrix/v2:computeRouteMatrix` with `{ origin, destinations }` that answers
  a straight-line travel time for each destination.

What Feature 1 adds (see the work split):

- An outage switch, for example `POST /control` with `{ "mode": "up" | "down" | "slow" }`,
  so the QAS-2 test can make every call time out or fail.
- A request counter, so a test can show the circuit breaker stops calling while open.

Run it on its own with `node server.ts` (Node 22.18 or later runs TypeScript files directly).
