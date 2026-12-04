import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { HYBRID_GROUPS, TLS_POLICY, supportsHybridGroups } from './tls-policy.js';

// A throwaway ECDSA P-256 certificate for "localhost", made with the openssl command when it
// is installed (it is on Linux and macOS, and in CI). Nothing secret is kept.
function makeCertificate(dir: string): { key: string; cert: string; certFile: string } | null {
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ], { stdio: 'ignore' });
  } catch {
    return null;
  }
  return { key: readFileSync(join(dir, 'key.pem'), 'utf8'), cert: readFileSync(join(dir, 'cert.pem'), 'utf8'), certFile: join(dir, 'cert.pem') };
}

const dir = mkdtempSync(join(tmpdir(), 'rapidmed-tls-'));
const certificate = makeCertificate(dir);
const canTest = supportsHybridGroups() && certificate !== null;

async function startServer(groups: string): Promise<{ server: https.Server; port: number }> {
  const server = https.createServer({ key: certificate!.key, cert: certificate!.cert, minVersion: 'TLSv1.3', ecdhCurve: groups }, (_req, res) => {
    res.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: (server.address() as AddressInfo).port };
}

/** Opens one TLS connection; answers 'connected' or the reason it failed. */
function connect(port: number, options: tls.ConnectionOptions): Promise<string> {
  return new Promise((resolve) => {
    const socket = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', ca: certificate!.cert, ...options }, () => {
      socket.end();
      resolve('connected');
    });
    socket.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });
}

describe.skipIf(!canTest)('TLS policy: TLS 1.3 with hybrid ML-KEM key exchange', () => {
  let hybrid: { server: https.Server; port: number };
  let classical: { server: https.Server; port: number };

  beforeAll(async () => {
    hybrid = await startServer(TLS_POLICY.groups);
    classical = await startServer('X25519:P-256');
  });

  afterAll(() => {
    hybrid.server.close();
    classical.server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('prefers X25519MLKEM768, then SecP256r1MLKEM768, and nothing classical alone', () => {
    expect(TLS_POLICY.groups.split(':')).toEqual([...HYBRID_GROUPS]);
    expect(TLS_POLICY.minVersion).toBe('TLSv1.3');
  });

  it('connects to a server that has the hybrid groups', async () => {
    expect(await connect(hybrid.port, { minVersion: 'TLSv1.3', ecdhCurve: TLS_POLICY.groups })).toBe('connected');
    expect(await connect(hybrid.port, { minVersion: 'TLSv1.3', ecdhCurve: 'SecP256r1MLKEM768' })).toBe('connected');
  });

  it('refuses a server that offers only classical key exchange, and the other way round', async () => {
    expect(await connect(classical.port, { minVersion: 'TLSv1.3', ecdhCurve: TLS_POLICY.groups })).not.toBe('connected');
    expect(await connect(hybrid.port, { ecdhCurve: 'X25519:P-256' })).not.toBe('connected');
  });

  it('refuses TLS 1.2', async () => {
    expect(await connect(hybrid.port, { maxVersion: 'TLSv1.2' })).not.toBe('connected');
  });

  // applyTlsPolicy() changes defaults for the whole process, so it runs in a child process:
  // fetch() there must follow it without any option of its own.
  it('makes fetch() in the engine process use the policy', async () => {
    const policyFile = fileURLToPath(new URL('./tls-policy.ts', import.meta.url));
    const script = [
      `const { applyTlsPolicy } = await import(${JSON.stringify(policyFile)});`,
      `if (process.env.APPLY === '1' && !applyTlsPolicy()) { console.log('unsupported'); process.exit(0); }`,
      'try { const r = await fetch(process.env.TARGET); console.log(r.status); }',
      "catch (e) { console.log('refused'); }",
    ].join('\n');
    const run = (target: number, apply: boolean) =>
      new Promise<string>((resolve) => {
        execFile(process.execPath, ['--input-type=module', '-e', script], {
          env: { ...process.env, NODE_EXTRA_CA_CERTS: certificate!.certFile, TARGET: `https://localhost:${target}/`, APPLY: apply ? '1' : '0', NO_PROXY: 'localhost,127.0.0.1', NODE_USE_ENV_PROXY: '' },
        }, (_error, stdout) => resolve(stdout.trim()));
      });

    expect(await run(classical.port, false)).toBe('200'); // without the policy, a classical server is fine
    expect(await run(classical.port, true)).toBe('refused');
    expect(await run(hybrid.port, true)).toBe('200');
  });
});
