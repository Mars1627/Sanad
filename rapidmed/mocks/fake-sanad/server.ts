/**
 * Fake Sanad: a stand-in for Sanad PHDMS, which speaks HL7 FHIR R4 (SAD Table 12, I6).
 * Owner: Marwan. This is only the starting frame; see README.md for what to add.
 *
 * Run: node server.ts   (Node 22.18+ runs TypeScript directly)
 * All patients here are made up (C4: synthetic data only).
 */
import { createServer, type ServerResponse } from 'node:http';

const port = Number(process.env.PORT ?? 4002);

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/fhir+json' });
  res.end(JSON.stringify(body));
}

/** One made-up patient, so the frame has something to return. */
const allergiesOf: Record<string, string[]> = {
  'P-1029': ['Penicillin'],
};

function bundle(resources: unknown[]): unknown {
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    entry: resources.map((resource) => ({ resource })),
  };
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { status: 'ok', service: 'fake-sanad' });
  }

  if (req.method === 'GET' && url.pathname === '/fhir/metadata') {
    return send(res, 200, { resourceType: 'CapabilityStatement', status: 'active', fhirVersion: '4.0.1', kind: 'instance' });
  }

  if (req.method === 'GET' && url.pathname === '/fhir/AllergyIntolerance') {
    const patient = url.searchParams.get('patient') ?? '';
    const resources = (allergiesOf[patient] ?? []).map((text) => ({
      resourceType: 'AllergyIntolerance',
      patient: { reference: `Patient/${patient}` },
      code: { text },
    }));
    return send(res, 200, bundle(resources));
  }

  send(res, 404, { resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found' }] });
});

server.listen(port, () => console.log(`fake-sanad listening on port ${port}`));
