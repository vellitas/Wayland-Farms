# Wayland Farms

Custom seed-store commerce app that replaces WordPress + Ecwid. Monorepo:

```
apps/
  storefront/   Next.js customer-facing store        (Vercel)
  admin/        Next.js merchant admin               (Vercel)
packages/
  db/           Drizzle schema + Neon client + Ecwid migration scripts
```

**Stack:** Next.js (Vercel) · Neon Postgres + Drizzle · Stripe embedded Checkout + Stripe Tax · Cloudflare R2 + Images · Clerk auth · Postgres full-text search.

## Setup

```bash
pnpm install
cp .env.example .env   # then fill in DATABASE_URL + Ecwid token
```

## Ecwid migration (run before cancelling Ecwid)

```bash
pnpm ecwid:export   # snapshot store → data/ecwid-export/<timestamp>/ (read-only)
pnpm db:push        # create tables in Neon
pnpm ecwid:import   # load the snapshot into Neon
```

## Database

```bash
pnpm db:generate    # generate SQL migrations from schema changes
pnpm db:push        # push schema to Neon (dev)
pnpm db:studio      # browse data
```

## Build status

- [x] **Phase 0** — monorepo, Drizzle schema, Ecwid export/import scripts
- [x] **Phase 1** — storefront + Stripe checkout
- [x] **Phase 2** — admin
- [x] **Phase 3** — UX differentiators: search, compare, grow lists, chile heat/Scoville filter, bundles
- [~] Phase 4 — growth: coupons ✓, abandoned cart ✓, accounts + reorder ✓; remaining: marketing email, loyalty
