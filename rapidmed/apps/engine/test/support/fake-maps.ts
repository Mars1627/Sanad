import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface FakeMapsStats {
  mode: 'up' | 'slow' | 'down';
  delay_ms: number;
  /** Route-matrix calls received. */
  requests: number;
  elements: number;
}

export interface FakeMaps {
  /** Base URL to give the engine as ROUTES_BASE_URL. */
  url: string;
  control(change: { mode?: FakeMapsStats['mode']; delay_ms?: number; reset_stats?: boolean }): Promise<FakeMapsStats>;
  stats(): Promise<FakeMapsStats>;
  close(): Promise<void>;
}

/** Starts mocks/fake-maps on a free port, as its own process, like Compose does. */
export async function startFakeMaps(): Promise<FakeMaps> {
  const script = fileURLToPath(new URL('../../../../mocks/fake-maps/server.ts', import.meta.url));
  const child: ChildProcess = spawn(process.execPath, [script], {
    env: { ...process.env, PORT: '0', MODE: 'up', DELAY_MS: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('fake-maps did not start within 10 s')), 10_000);
    let output = '';
    child.stdout!.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      const match = /listening on port (\d+)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once('exit', (code) => reject(new Error(`fake-maps exited with ${code}`)));
  });
  child.stdout!.resume();
  const url = `http://127.0.0.1:${port}`;
  const call = async (path: string, init?: RequestInit) => (await (await fetch(`${url}${path}`, init)).json()) as FakeMapsStats;
  return {
    url,
    control: (change) => call('/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) }),
    stats: () => call('/stats'),
    close: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}
