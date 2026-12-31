# Agent instructions

This file is the single source of instructions for coding agents working in this repository. Never create a `CLAUDE.md` file or symlink.

## Architecture & Framework Pin

- Built on `@agent-native/core`, `@agent-native/toolkit`, and `@agent-native/agentkit` pinned to exact `0.208.0` (with ThinkWork's three `patches/*.patch` files wired via `pnpm.patchedDependencies` in `package.json`). Do not bump or unpin these packages unless explicitly instructed.
- Metadata manifest: `thinkwork-app.json`.

## Actions (`actions/*.ts`)

- Actions are the shared contract for UI, HTTP, in-app agent, and MCP clients.
- Every `defineAction` MUST explicitly declare its exposure fields:
  - `agentTool: boolean`
  - `mcpTool: boolean`
  - `needsApproval: boolean` (or predicate)
  - `allowPersistentApproval: boolean`
- For UI-only actions (never callable by agents or MCP), set `agentTool: false, toolCallable: false, mcpTool: false, needsApproval: false, allowPersistentApproval: false`.
- Keep `actions/run.ts` intact (it is the CLI runner).

## UI & Styling (`app/`)

- Use ShadCN components built on `@base-ui/react`, Tailwind CSS, and `@tabler/icons-react`.
- NEVER install or import `radix-ui` or `@radix-ui/*`.
- Keep the 40px top `<AppHeader />` (`app/components/shell/AppHeader.tsx`) and `<AppShell />` intact so the ThinkWork Studio app switcher, Feedback link, and AI assistant sidebar remain consistent across apps.
- The sign-in pages (`server/studio-auth/pages.ts`) are sent without the app's stylesheet and repeat its colors. When you change the theme in `app/global.css`, change them there too; `tests/studio-sign-in-page.spec.ts` fails until they match.
- The framework's own screens (Settings, the assistant, sharing) take their wording from `app/i18n.ts`, given to `<AppProviders>` in `app/root.tsx`. Without it they show label names such as "Search placeholder". English is bundled; keep the other languages as `import()` so a page does not download all eleven.
- Sign a person out with `signOut({ redirectTo: "/sign-in?manual=1" })`. Without `manual=1`, the sign-in page signs them straight back in.

## Database, Multi-Tenancy & ODS Readiness (`server/db/`)

- Schema lives in `server/db/schema.ts` and additive SQL migrations live in `server/db/migrations/NNNN_<name>.sql` (never edit an already-applied migration).
- Every application table MUST include `org_id TEXT NOT NULL` and store timestamps as `BIGINT` epoch milliseconds. Always scope queries by `org_id`.
- Every column holding a member email or user id MUST be registered via `registerIdentityColumns(...)` in `server/db/index.ts` so `agent-native doctor` and member offboarding pass.
- For System-of-Record entities (accounts, orders, contacts, etc.) that participate in inbound sync or outbound ODS / GEI extraction:
  - Mint primary keys with `uuidv7()` from `server/lib/uuidv7.ts` (RFC 9562 monotonic time-ordered UUIDs).
  - Record source system mappings in `external_xrefs` via `upsertExternalXref` in `server/db/xrefs.ts` (`UNIQUE (org_id, source_system, entity_type, external_id)`).

## Security Boundary (Studio Better Auth OIDC)

- Authentication is delegated to ThinkWork Studio via OIDC + PKCE S256 (`server/studio-auth/`).
- NEVER weaken, bypass, or disable:
  - `server/routes/_app-auth/*` and `server/studio-auth/*` (RS256 JWKS verification, `https://thinkwork.ai/access` check, PKCE state cookie)
  - `server/middleware/01-studio-auth-routes.ts` (blocks local password sign-up/login/magic-link routes with 404 when `STUDIO_IDENTITY_ISSUER` is set)
  - `server/middleware/02-studio-session-expiry.ts` (redirects/refuses expired Studio OIDC sessions so live access revocations take effect)
  - `server/middleware/auth.ts` (`runAuthGuard`)
- Never commit secrets or `.env` files. Reference secrets only via environment variable names.

## Verification & Testing

- Write unit and database tests under `tests/` using Vitest and in-memory PGlite (`DATABASE_URL=pglite:memory`) — tests must run without Docker or a live Postgres server.
- Before finishing any change, run and pass:
  - `pnpm typecheck`
  - `pnpm test`
  - `pnpm build`
