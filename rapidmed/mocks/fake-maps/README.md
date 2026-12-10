# Fake maps service (owner: Omar, Feature 1)

A stand-in for the Google Routes API (route matrix and computeRoutes), so ranking can be tested without a Google key,
and the maps can be switched off on purpose (QAS-2). `docker compose up` starts it as `fake-maps`;
the engine reaches it at `ROUTES_BASE_URL`, and your computer at http://localhost:4001.

## The route matrix (Google's shape)

`POST /distanceMatrix/v2:computeRouteMatrix` with the `X-Goog-FieldMask` header (Google refuses a
request without one, and so does this):

```json
{
  "origins": [{ "waypoint": { "location": { "latLng": { "latitude": 31.2, "longitude": 29.9 } } } }],
  "destinations": [{ "waypoint": { "location": { "latLng": { "latitude": 31.21, "longitude": 29.94 } } } }],
  "travelMode": "DRIVE",
  "routingPreference": "TRAFFIC_AWARE"
}
```

It answers one element per origin and destination, like Google, leaving out indexes that are 0:

```json
[{ "status": {}, "condition": "ROUTE_EXISTS", "distanceMeters": 5152, "duration": "468s" }]
```

Times are the straight-line distance times 1.3 (roads), at about 40 km/h.

`POST /directions/v2:computeRoutes` (one origin, one destination, the same field mask rule) answers
`{"routes": [{"distanceMeters": 5152, "duration": "468s"}]}`, as Google does. The engine uses it
with `ROUTES_METHOD=routes`. Both count in `/stats` (a computeRoutes call is one element).

With a Google key in `rapidmed/.env` the engine asks Google instead of this service (see the
main README, "Real Google maps"); this service then only serves the tests.

## Switches for tests and demos

| Request | What it does |
| --- | --- |
| `POST /control` with `{"mode": "slow"}` | Answers only after 5 s, so every call times out (an outage, QAS-2) |
| `POST /control` with `{"mode": "down"}` | Answers 503 at once |
| `POST /control` with `{"mode": "up", "delay_ms": 300}` | Back to normal, with a 300 ms delay (QAS-3) |
| `POST /control` with `{"reset_stats": true}` | Sets the counters to 0 |
| `GET /stats` | Mode, delay, route-matrix calls and elements received (shows the breaker stopping calls) |
| `GET /health` | Up or not |

Start settings: `PORT` (0 picks a free port and prints it), `MODE`, `DELAY_MS`.
Run it on its own with `node server.ts` (Node 22.18 or later runs TypeScript files directly).
