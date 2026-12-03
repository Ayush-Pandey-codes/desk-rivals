# Desk Rivals

A browser pen-fighting game: flick ballpoint pens across a school desk, knock your rivals off the edge, last pen standing wins.

## What is in this repository

- **Game client** – React 19 + TypeScript UI with a Phaser 3 (WebGL) scene, procedural pen/desk artwork and procedural Web Audio sound.
- **Physics** – deterministic 240 Hz rigid-body simulation on Matter.js (`src/shared/physics.ts`) shared by browser and server.
- **Server** – Next.js App Router route handlers (`src/app/api/*`) with a server-authoritative match engine (`src/server/matches.ts`), PostgreSQL via Drizzle ORM.
- **Realtime** – Server-Sent Events with an automatic polling fallback (`src/server/realtime.ts`).
- **Sessions** – HTTP-only session cookie, with a bearer-token fallback (`Authorization` header) for browsers that refuse cookies, such as embedded previews or strict privacy modes.
- **Tests** – Vitest unit tests for physics, rules, AI and progression; Playwright browser smoke tests.

## Local setup

1. `npm install`
2. Copy `.env.example` to `.env` and point `DATABASE_URL` at a PostgreSQL database.
3. `npx drizzle-kit push` to create the tables.
4. `npm run dev` and open http://localhost:3000. A guest account is created automatically on first visit.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run build` / `npm run start` | Production build and server |
| `npx vitest run` | Unit tests |
| `npx playwright test` | Browser smoke tests (needs `npx playwright install chromium` and a running server) |
| `npx drizzle-kit push` | Apply schema changes |

## Architecture notes and deviations from the original brief

The brief asked for Vite + a separate Socket.IO/Prisma/Supabase stack. The hosting platform for this repository runs a single Next.js application, so the following substitutions were made:

| Brief | Implemented | Why |
| --- | --- | --- |
| Vite + React | Next.js App Router (React + TypeScript) | Platform runtime |
| Socket.IO | Server-Sent Events + polling with per-channel sequence numbers and replay logs | A custom Socket.IO server cannot be attached to the platform runtime |
| Prisma | Drizzle ORM | Platform database layer |
| Supabase Auth | Built-in auth: scrypt password hashing, PostgreSQL sessions, HTTP-only cookies, guest accounts, recovery codes | No Supabase project or keys are available in this environment |

## Deployment

- Frontend + API: any Node.js host that supports Next.js (Vercel, Render, Fly.io, a VPS). Set `DATABASE_URL` and `COOKIE_SECURE=true`.
- Database: managed PostgreSQL. Back up with `pg_dump` or the provider's snapshot feature.
- SSE needs a proxy that does not buffer `text/event-stream`; if it does, the client falls back to polling automatically.
- The realtime bus, presence and rate limiter are in-memory and therefore single-instance. Move them to Redis before scaling horizontally.

## Troubleshooting

- **"Too many requests"** – the in-memory rate limiter is per process; restart the server to clear it.
- **Match says "abandoned"** – matches with no activity for 15 minutes are abandoned so players are never stuck.
- **No sound** – browsers only allow audio after a click or tap; interact with the page once.
