# Development progress

## Completed and verified

- Physics core: mass, Coulomb sliding friction, air drag, spin from off-centre grabs, restitution, rails, elimination when the centre of mass leaves the desk. 22 Vitest tests pass.
- AI opponents (easy / medium / hard) that pick a legal flick and are simulated by the same server physics.
- Server-authoritative match engine for single player, practice, local pass-and-play (2-4 players plus optional CPUs), training challenges, championship and online (private rooms, casual and ranked matchmaking, rematch votes, forfeits, disconnect timeout claim).
- Accounts: guest accounts, registration (guest upgrade keeps progress), login, logout, password change, recovery codes. Coins, XP, levels, achievements, daily challenges, trophies and ratings are all granted server-side.
- Pen collection and shop: 12 pens, rarities, unlock requirements, loadouts, server-validated purchases.
- Social: search, friend requests, friends list with presence, room invitations, recent players, public profiles and match history.
- UI: main menu, play setup, online lobby, collection/shop, championship and leaderboards, friends, profile, settings, auth, in-match HUD, pause menu and results screen.
- Procedural artwork (pens, desks, shadows, effects) and procedural audio (effects, sliding noise, ambient music).
- Realtime delivery over SSE with polling fallback.
- API smoke test (41 checks), a cookie-less session test (16 checks) and three Playwright browser tests (menu to match to flick to CPU reply; all secondary screens; sign-up and play with cookies blocked).

## Known gaps and deviations

- Not deployed to any hosting provider; no custom domain, production database or backups exist yet.
- Stack substitutions: Next.js instead of Vite, Drizzle instead of Prisma, SSE instead of Socket.IO, built-in auth instead of Supabase Auth (see README).
- No email delivery: password recovery uses a one-time recovery code shown at registration.
- Realtime bus, presence and rate limiting are in-memory (single instance only).
- Cross-browser and mobile testing is limited to headless Chromium at 1280x720; Firefox, Safari, touch input and small screens are untested.
- No load testing, profiling or multiplayer test with two real browser sessions; multiplayer was verified through the API only.
- The walnut desk reuses the oak photo with a darker grade because the walnut texture could not be generated.
- Client-side prediction replays the server's frames when the local simulation disagrees; this path is untested outside Chromium.
- Ranked is 1v1 only; there is no spectating.

- Sessions use an HTTP-only cookie first and fall back to a bearer token stored in localStorage when cookies are refused. The token fallback is less resistant to XSS than the cookie, so keep user-provided text escaped (React does this) and avoid third-party scripts.
- The cross-origin check accepts forwarded hosts and bearer-token requests so reverse proxies that rewrite the Host header do not break state-changing calls.

## Next tasks

1. Deploy (app host + managed PostgreSQL) and set `COOKIE_SECURE=true`.
2. Run the Playwright suite on Firefox and WebKit and on mobile viewports; fix what breaks.
3. Add a two-browser multiplayer test and a reconnect test.
4. Move the realtime bus, presence and rate limiter to Redis if more than one instance is needed.
5. Decide whether to migrate auth to Supabase or keep the built-in provider; add email recovery if a mail provider is chosen.
6. Add privacy policy and terms pages before a public launch.

## Required environment variables

- `DATABASE_URL` – PostgreSQL connection string.
- `COOKIE_SECURE` – optional, set to `true` behind HTTPS.
