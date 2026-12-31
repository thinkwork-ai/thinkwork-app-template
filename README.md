# ThinkWork App Template

Golden scaffold repository for standalone ThinkWork applications built on **Agent-Native `0.208.0`** with ThinkWork Studio OIDC authentication, the native 40px `<AppHeader />` application switcher, and ODS-ready PostgreSQL/PGlite foundations.

## What Is Included

- **Pinned Agent-Native `0.208.0` runtime** (`@agent-native/core`, `@agent-native/toolkit`, `@agent-native/agentkit`) with ThinkWork's three framework patches wired via `pnpm.patchedDependencies`.
- **Studio Better Auth OIDC Relying Party (`server/studio-auth/`)**:
  - `GET /_app-auth/start` and `GET /_app-auth/callback` (OIDC Authorization Code + PKCE S256).
  - RS256 JWKS signature verification and strict `https://thinkwork.ai/access` (`{ app, org }`), `data_domains`, and `gei_steward` claim extraction.
  - JIT local user/organization/membership provisioning + `studio_auth_sessions` tracking.
  - Automatic 404 blocking of local password/magic-link routes and seamless re-authentication on Studio token expiry.
- **Native ThinkWork `<AppHeader />` & `<AppShell />` (`app/components/shell/`)**:
  - Built on `@base-ui/react`, Tailwind CSS, and `@tabler/icons-react` (zero Radix dependencies).
  - Searchable Studio app switcher, pinned app chips (`Shift+Enter` to pin, `Alt+Left/Right` to reorder), Feedback button, Settings link, and AI Assistant sidebar toggle.
  - Degrades cleanly when `STUDIO_URL` is offline or unconfigured in local development.
  - Opens each app in the environment the page is in, so switching from Test stays on Test.
  - Lists only apps that carry this header. `app/components/shell/header-apps.ts` names the ones to leave out.
- **Sign-in pages in the app's own colors (`server/studio-auth/pages.ts`)**: light or dark as the app is, "Signing you in to …" on the way to Studio, and a button only when it is needed. An open page renews its Studio sign-in in the background (`app/lib/keep-signed-in.ts`), and Settings, Sign out stays signed out.
- **ODS-Ready Database Foundation (`server/db/` & `server/lib/uuidv7.ts`)**:
  - Dependency-free RFC 9562 monotonic `uuidv7()` generator.
  - `external_xrefs` table and idempotent upsert helpers for inbound sync and outbound ODS / GEI (`ods.entity_xref`) extraction.
  - Zero-Docker PGlite test suite via Vitest.

## Local Development

```sh
cp .env.example .env
pnpm install
```

For offline local development without a running Studio identity issuer, unset `STUDIO_IDENTITY_ISSUER` and set `AGENT_NATIVE_LOCAL_DEV_BYPASS=1` in `.env`, then start the dev server:

```sh
pnpm dev
```

## Verification Commands

```sh
pnpm typecheck
pnpm test
pnpm build
```

## Production Deployment

1. Run database migrations before starting the new release:
   ```sh
   pnpm migrate:production
   ```
2. Build and run the container image:
   ```sh
   docker build -t thinkwork-app .
   docker run -p 3000:3000 --env-file .env.prod thinkwork-app
   ```
