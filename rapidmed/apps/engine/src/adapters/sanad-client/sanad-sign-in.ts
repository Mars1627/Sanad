import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { ProblemException } from '../../platform/http/problem.js';
import { mlDsaAvailable } from './akp-jwk.js';
import { type AssertionClaims, createClientAssertion, mlDsaSigner } from './client-assertion.js';
import { type ClientKey, loadOrCreateClientKey } from './client-key.js';

/** What RapidMed may read: the four parts of a summary, read-only (SMART v2 scopes). */
export const SANAD_SCOPE = 'system/Patient.rs system/AllergyIntolerance.rs system/Condition.rs system/MedicationStatement.rs';

const CLIENT_ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';

/** A token is renewed this long before it runs out, so no call goes out with a dying one. */
export const RENEW_BEFORE_MS = 60_000;

export interface TokenSettings {
  tokenUrl: string;
  clientId: string;
  timeoutMs: number;
}

export type MakeAssertion = (claims: AssertionClaims) => Promise<string>;

/**
 * Gets and keeps Sanad access tokens (SMART Backend Services, client credentials with
 * private_key_jwt). Tokens are opaque to RapidMed; one is reused until a minute before
 * it expires, and calls that need a token at the same moment share one request.
 */
export class SanadTokens {
  private token: { value: string; expiresAt: number } | null = null;
  private pending: Promise<string> | null = null;

  constructor(
    private readonly settings: TokenSettings,
    private readonly makeAssertion: MakeAssertion,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly logError: (message: string) => void = () => undefined,
  ) {}

  bearer(): Promise<string> {
    if (this.token && this.now() < this.token.expiresAt - RENEW_BEFORE_MS) return Promise.resolve(this.token.value);
    this.pending ??= this.requestToken().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  /** After Sanad answers 401 to a token it gave, the next bearer() asks for a new one. */
  forget(): void {
    this.token = null;
  }

  private async requestToken(): Promise<string> {
    const assertion = await this.makeAssertion({ clientId: this.settings.clientId, tokenUrl: this.settings.tokenUrl, now: this.now() });
    const form = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: SANAD_SCOPE,
      client_assertion_type: CLIENT_ASSERTION_TYPE,
      client_assertion: assertion,
    });

    let response: Response;
    try {
      response = await this.fetchFn(this.settings.tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: form,
        signal: AbortSignal.timeout(this.settings.timeoutMs),
      });
    } catch {
      throw sanadUnavailable('Sanad did not answer the sign-in request.');
    }

    if (!response.ok) {
      const answer = (await response.json().catch(() => ({}))) as { error?: string; error_description?: string };
      // 400 or 401 here means our key or settings are wrong, not that Sanad is down.
      if (response.status < 500) {
        this.logError(`Sanad refused RapidMed's sign-in: ${response.status} ${answer.error ?? ''} ${answer.error_description ?? ''}`.trim());
      }
      throw sanadUnavailable(`Sanad refused the sign-in (${response.status}).`);
    }

    const answer = (await response.json().catch(() => ({}))) as { access_token?: unknown; token_type?: unknown; expires_in?: unknown };
    if (typeof answer.access_token !== 'string' || typeof answer.expires_in !== 'number' || String(answer.token_type).toLowerCase() !== 'bearer') {
      throw sanadUnavailable('Sanad answered the sign-in without a usable token.');
    }
    this.token = { value: answer.access_token, expiresAt: this.now() + answer.expires_in * 1000 };
    return answer.access_token;
  }
}

export function sanadUnavailable(detail: string): ProblemException {
  return new ProblemException(503, { code: 'SANAD_UNAVAILABLE', title: 'Sanad is not answering', detail });
}

/**
 * RapidMed's sign-in to Sanad, for the Sanad FHIR client: `await signIn.bearer()` gives the
 * token for `Authorization: Bearer ...`. At start it loads RapidMed's ML-DSA-65 key, or makes
 * it the first time and writes the public key for registration with Sanad.
 */
@Injectable()
export class SanadSignIn implements OnModuleInit {
  private readonly log = new Logger('SanadSignIn');
  private readonly tokens: SanadTokens;
  private key: ClientKey | null = null;
  private missing = 'RapidMed has no signing key for Sanad yet.';

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.tokens = new SanadTokens(
      { tokenUrl: config.sanadTokenUrl, clientId: config.sanadClientId, timeoutMs: config.sanadTimeoutMs },
      (claims) => this.assertion(claims),
      fetch,
      Date.now,
      (message) => this.log.error(message),
    );
  }

  async onModuleInit(): Promise<void> {
    if (!(await mlDsaAvailable())) {
      this.missing = `ML-DSA needs Node.js 24.7 or later; this is ${process.version}.`;
      this.log.warn(`${this.missing} Patient summaries from Sanad are off until then.`);
      return;
    }
    try {
      const files = { keyFile: this.config.sanadClientKeyFile, jwksFile: this.config.sanadClientJwksFile };
      const { key, created } = await loadOrCreateClientKey(files);
      this.key = key;
      if (created) this.log.log(`Made RapidMed's ML-DSA-65 key for Sanad (kid ${key.kid}); register ${files.jwksFile} with Sanad.`);
    } catch (error) {
      // Sanad summaries stop; vital signs, beds and the rest keep working (R-3).
      this.missing = `RapidMed's key for Sanad could not be read: ${(error as Error).message}`;
      this.log.error(this.missing);
    }
  }

  bearer(): Promise<string> {
    return this.tokens.bearer();
  }

  forget(): void {
    this.tokens.forget();
  }

  private async assertion(claims: AssertionClaims): Promise<string> {
    if (!this.key) throw sanadUnavailable(this.missing);
    return createClientAssertion(mlDsaSigner(this.key), claims);
  }
}
