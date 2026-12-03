/**
 * The module boundaries, checked on every pull request (README "Rules that keep our
 * parts fitting together", rules 1 and 3; SAD Section 3.5; ADR-001 modular monolith).
 * Run: pnpm check:boundaries
 */
const ENGINE = '^apps/engine/src/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'modules-meet-at-index',
      comment: 'Rule 1: import another module only from its index.ts (its front door), never a file beside it.',
      severity: 'error',
      from: { path: `${ENGINE}modules/([^/]+)/` },
      to: {
        path: `${ENGINE}modules/[^/]+/`,
        pathNot: [`${ENGINE}modules/$1/`, `${ENGINE}modules/[^/]+/index\\.ts$`],
      },
    },
    {
      name: 'adapters-through-index',
      comment: 'Rule 3: a module uses an adapter only through the port its index.ts exports.',
      severity: 'error',
      from: { path: `${ENGINE}modules/` },
      to: { path: `${ENGINE}adapters/`, pathNot: `${ENGINE}adapters/[^/]+/index\\.ts$` },
    },
    {
      name: 'adapters-stay-apart',
      comment: 'An adapter does not reach into another adapter.',
      severity: 'error',
      from: { path: `${ENGINE}adapters/([^/]+)/` },
      to: { path: `${ENGINE}adapters/[^/]+/`, pathNot: `${ENGINE}adapters/$1/` },
    },
    {
      name: 'adapters-know-no-modules',
      comment: 'Ports and adapters (ADR-008): adapters implement ports and never depend on a module.',
      severity: 'error',
      from: { path: `${ENGINE}adapters/` },
      to: { path: `${ENGINE}modules/` },
    },
    {
      name: 'platform-has-no-business-rules',
      comment: 'The platform (settings, database, errors) never imports a module or an adapter.',
      severity: 'error',
      from: { path: `${ENGINE}platform/` },
      to: { path: `${ENGINE}(modules|adapters)/` },
    },
    {
      name: 'no-module-cycles',
      comment: 'Two modules may not depend on each other, even through their front doors.',
      severity: 'error',
      from: { path: `${ENGINE}(modules|adapters)/` },
      to: { circular: true },
    },
    {
      name: 'apps-talk-over-http',
      comment: 'The paramedic app and the portal share shapes through packages/contracts only, never engine code.',
      severity: 'error',
      from: { path: '^apps/(paramedic-app|portal)/' },
      to: { path: '^apps/engine/' },
    },
    {
      name: 'contracts-stand-alone',
      comment: 'packages/contracts is used by all three apps, so it imports none of them.',
      severity: 'error',
      from: { path: '^packages/contracts/' },
      to: { path: '^apps/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|node_modules)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'apps/engine/tsconfig.json' },
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
  },
};
