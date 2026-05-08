# ScopeSentry

ScopeSentry watches scopes-of-work for drift. Upload a contract or SOW (PDF / DOCX / Markdown), let the NLP layer extract deliverables, assumptions, and out-of-scope items, then have ScopeSentry monitor your Slack channels for messages that look like scope creep — quoting them back, surfacing them on mobile, and letting you bill or push back before the work is done for free.

## What's in the box

- **Scope ingestion** — PDF / DOCX / TXT / MD parsing → structured `ScopeItem`s (deliverable, assumption, out-of-scope) via the in-house NLP package.
- **Drift detection** — Slack message stream is scored against the current scope; messages that look like new asks become drift events with override / accept actions.
- **Quotes & client chat** — share a quote-only link; clients chat with a Claude-backed assistant that answers strictly within the scope envelope (signed JWT-gated).
- **Mobile app** — iOS Expo app for project owners: feed, project detail, drift queue, quote chat, Slack connect.

## Stack

- **API** — Fastify + TypeScript + Prisma (PostgreSQL) + BullMQ (Redis)
- **Web** — Next.js admin (workspace `apps/web`)
- **Mobile** — Expo / React Native (workspace `apps/mobile`)
- **Packages** — `@scopesentry/nlp` (scope parsing + drift scoring), `@scopesentry/shared` (enums + zod schemas)
- **Infra** — Turborepo, Docker Compose for local Postgres + Redis

## Layout

```
apps/
  api/      Fastify API + Prisma + BullMQ workers (drift, notifications)
  web/      Next.js admin dashboard
  mobile/   Expo app (iOS-first)
packages/
  nlp/      Scope parser + drift scorer
  shared/   Enums, zod schemas, shared types
```

## Quick start

```bash
# 1. Local services
docker compose up -d        # Postgres + Redis

# 2. Configure
cp apps/api/.env.example apps/api/.env
# Fill DATABASE_URL, REDIS_URL, ANTHROPIC_API_KEY,
# SLACK_CLIENT_ID/SECRET/SIGNING_SECRET, JWT_SECRET, NODE_ENCRYPTION_KEY

# 3. Install + migrate
npm install
npm run db:generate
npm run db:migrate

# 4. Run everything
npm run dev
```

For mobile dev, expose the API via ngrok and set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env`.

## Environment

`apps/api/.env` is **never** committed. The committed `.env.example` lists every variable the API needs. Slack OAuth callback expects a public URL — point `SLACK_REDIRECT_URI` at your ngrok host.

## License

Private — all rights reserved.
