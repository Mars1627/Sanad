/**
 * Fake maps service: a stand-in for the Google Routes API (SAD Table 12, I5).
 * Owner: Ziad. This is only the starting frame; see README.md for what to add.
 *
 * Run: node server.ts   (Node 22.18+ runs TypeScript directly)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const port = Number(process.env.PORT ?? 4001);

type LatLon = { lat: number; lon: number };

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

/** Straight-line distance in metres. */
function distanceM(a: LatLon, b: LatLon): number {
  const r = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return send(res, 200, { status: 'ok', service: 'fake-maps' });
    }

    // Same idea as Google's computeRouteMatrix: one origin, many destinations.
    if (req.method === 'POST' && req.url === '/distanceMatrix/v2:computeRouteMatrix') {
      const body = (await readJson(req)) as { origin: LatLon; destinations: LatLon[] };
      const rows = body.destinations.map((destination, index) => {
        const metres = distanceM(body.origin, destination) * 1.3; // roads are longer than a straight line
        const seconds = Math.round(metres / 11); // about 40 km/h in city traffic
        return { originIndex: 0, destinationIndex: index, distanceMeters: Math.round(metres), duration: `${seconds}s` };
      });
      return send(res, 200, rows);
    }

    send(res, 404, { error: 'not found' });
  } catch (error) {
    send(res, 400, { error: String(error) });
  }
});

server.listen(port, () => console.log(`fake-maps listening on port ${port}`));
