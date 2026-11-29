# ChooLink frontend build kit

This kit tells Claude Code exactly how to build the ChooLink frontend in 10 phases, against the ChooLink API you already have.

## 1. Folder layout

Put the backend and frontend side by side:

```
choolink/
  choolink-api/      ← the backend zip, unzipped
  frontend/          ← your Next.js app
```

Create the app (accept the defaults: TypeScript, ESLint, Tailwind, `src/` directory, App Router, Turbopack; import alias `@/*`):

```bash
cd choolink
npx create-next-app@latest frontend
```

## 2. Copy this kit into `frontend/`

Copy `CLAUDE.md`, `PROGRESS.md`, `docs/` and `phases/` into `frontend/`.

> If create-next-app made its own `CLAUDE.md` (newer versions contain just the line `@AGENTS.md`), replace it with this one **and keep that `@AGENTS.md` line at the very top**, so Claude Code also reads the Next.js version notes.

Then `cd frontend && git init && git add -A && git commit -m "kit"` if create-next-app did not already initialise git.

## 3. Run the backend locally

In `choolink-api/`: `npm install`, fill `.env` (use Paystack **test** keys, `SMS_PROVIDER=console`, `EMAIL_PROVIDER=console`, `STORAGE_DRIVER=local`, and `FRONTEND_URL=http://localhost:3001`), then `npm run db:migrate && npm run seed && npm run seed:admin && npm run dev` (port 3000).

## 4. Run each phase in Claude Code

Open Claude Code **in the `choolink/` folder** (so it can read both projects) or in `frontend/` with `../choolink-api` readable. Then for each phase paste:

```
Read frontend/CLAUDE.md, frontend/docs/DESIGN.md, frontend/docs/SCREENS.md, frontend/PROGRESS.md
and frontend/phases/01-foundation.md. Build phase 1 completely in frontend/, following every rule.
Check the backend code for every endpoint you use. Run lint, typecheck and build, exercise the
"Done when" list against the local backend, update PROGRESS.md, and commit.
```

Change the phase file each time: `02-design-system.md`, `03-shells-auth.md`, and so on up to `10-hardening-qa.md`.

Tips:
- **One phase per session.** Start a fresh Claude Code session (or `/clear`) for each phase; PROGRESS.md carries the memory between them.
- At the end of each phase, open the app yourself (`npm run dev` → http://localhost:3001) and try the "Done when" flows on your phone (same Wi-Fi, `http://<your-PC-IP>:3001`; add that origin to the backend's `ALLOWED_ORIGINS`).
- If something looks off, tell Claude Code in the same session before moving on: "the food cards feel cramped on 360px; give the image more room and reduce the meta text".
- Backend changes: if Claude Code records a "Backend gap" in PROGRESS.md, bring it back to me (or ask Claude Code to make the change in `choolink-api` explicitly).

## Phase overview

| # | Phase | Result |
|---|---|---|
| 1 | Foundation | tokens, font, logo, secure BFF + cookie sessions, formatting |
| 2 | Design system | every UI component plus a dev gallery |
| 3 | Shells & auth | customer, vendor and admin navigation; guards; register / verify / login / reset / admin activation |
| 4 | Marketplace & cart | home, explore, meal sheet, storefronts, single-vendor cart priced by the server |
| 5 | Checkout & orders | Paystack checkout, payment result, order tracking with handover code, account |
| 6 | Pay for Me & community | payer link page, community feed and funding, thank-yous |
| 7 | Vendor workspace | apply wizard, live orders board, menu, storefront, payout, staff, analytics |
| 8 | Rider & admin | rider link page, full admin console |
| 9 | Notifications & PWA | notification centre, Web Push, install, offline, updates |
| 10 | Hardening | edge cases, accessibility, performance, security headers, Playwright E2E |
