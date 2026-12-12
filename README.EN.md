# RideKorea

A monorepo for an app that lets cyclists in the Seoul metropolitan area design, discover, and share cycling routes.

If you want to learn app development from scratch alongside this project, start with the [Project Learning Guide](docs/learning-guide/README.md) for the big picture and a step-by-step hands-on sequence.

## Structure

- `apps/mobile`: Mobile app built with Expo SDK 57 + Expo Router
- `apps/admin`: Next.js 16 admin web app for reviewing reports
- `packages/domain`: Provider-neutral map/routing contracts, plus geo/GPX logic
- `services/routing-gateway`: JWT verification, rate limiting, caching, and Valhalla response normalization
- `supabase`: PostGIS schema, RLS, atomic RPCs, and DB tests
- `infra/valhalla`: Valhalla 3.8.3 production configuration

## Getting Started Locally

You need Node.js 22 or later, pnpm 11, Python 3.11 or later (`python3`, used for TMS conversion and tests), the Android SDK, and Docker. For initial setup and failure recovery, follow the [App Development Run Guide](docs/learning-guide/12-app-development-run-guide.md). For preparing traffic data, see the [TMS Integration Guide](docs/tms-traffic.md).

```bash
pnpm install
pnpm app:dev
```

`app:dev` runs type checks, tests, and tooling checks, fills in any recoverable local public environment settings, passes the emulator, Valhalla, gateway, and real-route canary checks, and then launches RideKorea. To only check the environment, use `pnpm app:env`; to only check status, use `pnpm app:status`; to shut everything down, use `pnpm app:stop`.

If you need an Android development APK, use `pnpm app:android:build`. This command goes through a local guard that prevents duplicate builds, all-ABI builds, and unbounded builds. You only need `pnpm app:android:rebuild` when you have actually changed native configuration.

Until you have prepared the Valhalla graph, you can verify the app → gateway → map route polyline flow using a development-only mock provider. The returned routes are straight-line-based visual test data and must never be used for actual riding.

```bash
pnpm --filter @veloway/routing-gateway dev:mock
adb reverse tcp:4100 tcp:4100
```

Naver Map does not run in Expo Go. Set your Client ID and then use an Expo development build. Domain and gateway tests can still be run without the key.

In an environment with the Supabase CLI and Docker installed, validate the local DB in the following order.

```bash
# One-time setup: a dedicated network that binds local Supabase ports to 127.0.0.1 only
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 ridekorea-local

pnpm supabase:start
pnpm supabase:reset
pnpm supabase:test
pnpm supabase:advisors
```

Run `adb reverse tcp:54321 tcp:54321` so the Android emulator can reach the local API. In `apps/mobile/.env.local`, set only `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and the `PUBLISHABLE_KEY` shown by `supabase status -o env`. Do not put `SECRET_KEY` or `SERVICE_ROLE_KEY` in the mobile environment file.

For the account deletion Edge Function, set the server-only `SUPABASE_SECRET_KEY` and `SUPABASE_PUBLISHABLE_KEY`, and deploy it with JWT verification enabled. Do not put either value in the mobile app or in a `NEXT_PUBLIC_` environment.

New Supabase projects may have automatic Data API exposure turned off. The initial migration declares all required `GRANT`s and RLS policies, so do not remove one without the other.

## Agent Roles

- **Codex — App development**: Responsible for feature, UI, and backend implementation, bug fixes, testing, builds, and technical documentation.
- **Claude — Mobile app release consultant and executor**: Responsible for release planning, Google Play Console registration and submission, store assets, test distribution operations, review responses, and release operations.

`pnpm app:dev` launches the app after running the standard automated tests and verifying the local runtime environment.
For roles and handoff criteria, see [Agent Roles](docs/release/agent-roles.md); for Claude's working guidelines, see [CLAUDE.md](CLAUDE.md).

## Release Blockers

No external beta will be distributed until the [Map & Data Gate](docs/legal-and-data-gate.md) is approved, 20 representative Seoul metropolitan area routes have been field-verified, and RLS security validation is complete.
