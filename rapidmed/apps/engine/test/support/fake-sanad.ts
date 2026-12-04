import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface FakeSanad {
  /** Base URL to give the engine as SANAD_BASE_URL. */
  url: string;
  /** Its token URL, which is also the "aud" the client assertion must name. */
  tokenUrl: string;
  close(): Promise<void>;
}

/**
 * Starts mocks/fake-sanad on a free port, as its own process, like Compose does.
 * `env` sets its settings, for example REGISTERED_KEYS_FILE (RapidMed's public keys).
 */
export async function startFakeSanad(env: Record<string, string> = {}): Promise<FakeSanad> {
  const script = fileURLToPath(new URL('../../../../mocks/fake-sanad/server.ts', import.meta.url));
  const child: ChildProcess = spawn(process.execPath, [script], {
    env: { ...process.env, PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('fake-sanad did not start within 10 s')), 10_000);
    let output = '';
    child.stdout!.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      const match = /listening on port (\d+)/.exec(output);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once('exit', (code) => reject(new Error(`fake-sanad exited with ${code}`)));
  });
  child.stdout!.resume();
  // "localhost", as fake Sanad names its own token URL when TOKEN_URL is not set.
  const url = `http://localhost:${port}`;
  return {
    url,
    tokenUrl: env.TOKEN_URL ?? `${url}/oauth/token`,
    close: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill();
      }),
  };
}
