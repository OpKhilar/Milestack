# MileStack — Code & Design Escrow Platform (MVP)

Milestone-based escrow for freelancers and clients, built with **Next.js (App
Router) · Supabase · Tailwind CSS · shadcn/ui**. Client funds are locked in
escrow per milestone and released when the work is verified (GitHub PR, Figma
approval, or manual review) — or automatically after the review deadline.

## Global brand palette

The three brand colors are enforced at two levels, so **every** shadcn/ui
component inherits them automatically:

| Role | Hex | HSL (CSS var) | Used for |
| --- | --- | --- | --- |
| Primary | `#6C151E` | `354 67% 25%` (`--primary`) | Navbar, headings, primary buttons, active states |
| Accent | `#0F3D3A` | `176 61% 15%` (`--accent`) | Key CTAs, payment badges, step indicators, progress bars |
| Surface | `#F5DABF` | `30 73% 85%` (`--background`) | Canvas background, neutral card fills, subtle borders |

- `app/globals.css` — root CSS variables (`:root { --primary: 354 67% 25%; … }`),
  including derived tokens (card, border, muted, ring) that stay inside the
  same warm palette.
- `tailwind.config.js` — maps `primary`, `accent`, `background`, etc. to
  `hsl(var(--…))`, so all Tailwind utilities and shadcn components resolve to
  the brand colors. Headings default to `text-primary` in the base layer.

To rebrand, change the three variables in `globals.css` — nothing else.

## Getting started

```bash
cp .env.example .env.local   # fill in your Supabase URL + keys
npm install
npm run dev                  # http://localhost:3000
```

Apply the database schema with the Supabase CLI:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push             # runs 00001_initial_schema, 00002, 00003
```

…or paste each of `supabase/migrations/00001…00003` into the Supabase SQL
editor in order. Without env vars the app still runs: every server action and
API route returns a friendly setup error instead of crashing.

## Database schema (`supabase/migrations/00001_initial_schema.sql`)

- **users** — profile rows keyed to `auth.users` (`id`, `email`, `role`
  `freelancer|client`, `full_name`, `github_username`, `upi_id`,
  `created_at`). A trigger auto-creates the profile on signup from
  `raw_user_meta_data` (`role`, `full_name`).
- **projects** — `title`, `description`, `freelancer_id` (FK), `client_email`,
  `client_id` (FK, nullable invite), `total_amount`, `status`
  `draft|active|completed|disputed`, `created_at`.
- **milestones** — `project_id` (FK), `title`, `amount`, `status`
  `pending_deposit|funded_in_escrow|ready_for_review|released|disputed`,
  `verification_type` `github_pr|figma_approval|manual_review`, GitHub PR fields
  (`github_repo_owner`, `github_repo_name`, `github_pr_number`), `figma_file_key`,
  `submitted_at`, `auto_release_deadline`, `created_at`. A trigger rejects
  milestone sums larger than the project's `total_amount`.
- **escrow_transactions** — `milestone_id` (FK), `razorpay_order_id` (unique),
  `razorpay_payment_id`, `razorpay_transfer_id`, `amount`, `status`
  `locked|released|refunded`, `created_at`. Written only by the Razorpay
  webhook using the service role.
- **disputes** — `milestone_id` (FK), `raised_by_id` (FK), `reason`,
  `evidence_url`, `status` `open|resolved_freelancer|resolved_client`,
  `created_at`. Opening a dispute flips the milestone to `disputed` and the
  project to `disputed` via trigger.

Later migrations: `00002_dispute_refunded_status.sql` adds the `refunded`
status + `razorpay_refund_id`; `00003_write_guards.sql` adds the trigger
guards described next.

### Row Level Security

RLS is enabled on all five tables. Freelancers and clients can only see and
touch projects they belong to (`freelancer_id` / `client_id`), and everything
below a project inherits that scope:

- `users` — read your own row (and the basic profile of anyone you share a
  project with); update/delete only yourself.
- `projects` — select/update where you are a member; insert only as yourself
  as freelancer; delete only your own drafts.
- `milestones` — full access only via `is_project_member(project_id)`.
- `escrow_transactions` — members can read; writes come from the webhook
  service role (bypasses RLS) so money never moves from the browser.
- `disputes` — members can read; only the raiser can insert; updates allowed
  while the dispute is open; resolution is server-side.

The helpers `is_project_member()` / `is_milestone_member()` are
`security definer` to avoid recursive policy evaluation.

Invitees get two extra narrow policies: before accepting an invite they can
see/update **only** the project whose `client_email` matches their auth email
(`client_id is null`), and the update is forced to set `client_id = auth.uid()`.

### Write guards (`supabase/migrations/00003_write_guards.sql`)

RLS decides **who** can touch a row; triggers decide **what** they can do —
closing loopholes a member session could otherwise reach through the REST API
with its own cookies:

- milestone **terms lock** the moment funds are in escrow (amount,
  verification type, PR target, Figma key, project binding);
- milestone **status transitions** are pinned to the escrow flow: members may
  submit only `manual_review` work by hand (verified work flips only via its
  automated check), only the **client** may approve `ready_for_review →
  released`, and a freelancer can never self-release;
- only **unfunded** milestones can be deleted (an escrow transaction must
  outlive any session);
- a contract's parties, budget and invited email are immutable; the only
  client-side project moves are invite acceptance and the dispute freeze;
- a session may edit only its own contact/payout fields (`users`), never
  identity, and the role can only be set to the one chosen at sign-up;
- disputes: one open case per milestone (unique index), only on
  fund-backed milestones, and resolved rows are frozen.

All guards pass through for trusted paths (service role, webhooks, cron) —
they run with `auth.uid() IS NULL`.

`release_due_milestones()` releases milestones past their
`auto_release_deadline` and completes fully-released projects — schedule it
hourly with pg_cron (comment at the bottom of the migration).

## Server-side data access

Supabase clients (all RLS-scoped, `@supabase/ssr`):

- `lib/supabase/client.ts` — browser client
- `lib/supabase/server.ts` — Server Actions & Route Handlers (cookie session)
- `lib/supabase/admin.ts` — service-role client (trusted server only)
- `middleware.ts` — refreshes auth session cookies on every request

**Server Actions** (`app/actions/`): `listProjects`, `getProject`,
  `createProject`, `generateContract`, `acceptProjectInvite`,
  `createMilestone`, `updateMilestone` (unfunded terms only),
  `submitMilestoneForReview` (manual-review milestones only), `checkGithubPr`
  (manual PR sync), `releaseMilestone`, `listMilestones`, `raiseDispute`,
  `resolveDispute` (admin) — each returns `{ data, error }`.
  `app/actions/auth.ts` adds `updatePayoutProfile` (name / GitHub username /
  UPI VPA, validated to match the DB guard).

**REST routes**: `GET|POST /api/projects`, `GET|POST /api/milestones?projectId=…`
— same RLS guarantees via the cookie session; `401` when signed out. Payment
routes are public by design (the payer may be anonymous):
`POST /api/razorpay/order`, `POST /api/razorpay/verify`,
`POST /api/razorpay/webhook`. Automation routes:
`POST /api/webhooks/github` (HMAC), `POST /api/verify/figma` (session),
`GET|POST /api/cron/auto-release` (bearer secret).

## UI

- Landing page (`app/page.tsx`) — hero, accent step indicators, sample escrow
  card with payment badges + progress, feature grid, CTA band.
- Dashboard (`app/dashboard/page.tsx`) — server-rendered project list via
  server actions, milestone status badges, escrow progress, and a
  create-project form (`components/dashboard/project-form.tsx`). Project
  cards link to their public contract.
- Contract generator (`app/projects/new`) and shared client agreement
  (`app/contract/[projectId]`) — see the dedicated section below.
- shadcn/ui components in `components/ui/` (button, badge, card, input, label,
  textarea, select, separator, progress, tabs, table, alert, skeleton), all
  themed from the brand CSS variables. The `accent` badge/button variants and
  `Progress` fill use the accent color per the design system.

## Authentication

- **Email + password** — `/auth/login` and `/auth/signup` (role picker:
  freelancer or client, captured in `raw_user_meta_data` and propagated to the
  `users` table by the signup trigger).
- **GitHub + Google OAuth** — "Continue with (GitHub|Google)" starts the flow
  and lands on `/auth/callback`, which exchanges the code, applies the role
  chosen on the signup form (it rides along as `?role=`, written to both
  `user_metadata` and `users.role`), and routes by role
  (`client` → `/dashboard/client`, otherwise `/dashboard/freelancer`).
  Enable each in Supabase → Authentication → Providers and add
  `https://YOUR_PROJECT.supabase.co/auth/v1/callback` as the provider
  callback. For Google, create an OAuth client ID/secret under Google Cloud
  Console → APIs & Services → Credentials (Web application) with that same
  callback URL — the credentials live in Supabase, never in this app.
- **Server Actions** in `app/actions/auth.ts`: `loginWithEmail`,
  `signUpWithEmail`, `signInWithGitHub`, `signInWithGoogle`, `signOut`.
- **Middleware protection** — `middleware.ts` refreshes the session and
  redirects unauthenticated `/dashboard/*` requests to
  `/auth/login?next=…` (target preserved), and bounces signed-in users off
  the login/signup pages to their role's dashboard. Server Components re-check
  auth as defense in depth.

### Styling contract

- Auth buttons: **Primary `#6C151E`** (`Button` default variant).
- Auth card surfaces: **Background `#F5DABF`** on a soft primary-tinted canvas.
- Dashboard header/nav: **Primary `#6C151E`**, active link underlined in accent.
- Metric cards ("Total locked in escrow", "Milestones pending review", …):
  accent rail + accent value on neutral card fill.
- Status badges are **tint variations of Accent `#0F3D3A`**:
  `funded_in_escrow` solid accent, `ready_for_review` strong tint
  (`bg-accent-tint-strong`), `released` soft tint (`bg-accent-tint-soft`),
  plus an accent outline variant. Tint tokens live in `globals.css`.

## Dashboards

- `/dashboard` — role-aware redirect (freelancer vs client).
- `/dashboard/freelancer` — escrow metrics (locked, pending review, awaiting
  deposit, released), project cards, and the create-project form. Metrics
  only count projects the user freelances.
- `/dashboard/client` — commitment/escrow/review metrics, pending invite
  acceptance, an **Accent `#0F3D3A` review banner** (solid, pulsing, shown
  while any milestone is `ready_for_review`), and the solid **Primary
  `#6C151E` "Approve & Release Funds"** button (Route payout) on submitted
  milestones.
- **Milestone rows** (both dashboards) show the full verification picture:
  the release gate with a live link (PR # on GitHub / the Figma file), its
  waiting-state ("waiting for PR merge", "verified — awaiting approval"),
  the submitted date and the auto-release countdown. Per-row actions:
  "Submit for review" (manual-review only), "Check PR", "Verify in Figma",
  "Approve & Release Funds", an inline **Raise dispute** form (freezes the
  escrow; admin resolves), and — for the freelancer — **Edit** on unfunded
  milestones (fix a wrong PR number / Figma key without recreating the
  contract).
- `/dashboard/settings` — contact + payout details. The UPI VPA saved here
  is where Route transfers land; the page also explains how payouts fail
  safely and retry.

Data comes from `lib/metrics.ts` (`getFreelancerOverview`,
`getClientOverview`) through the cookie-scoped server client, so RLS governs
every row. Shared pieces: `components/dashboard/` (header, metric card,
project card, milestone actions).

## Project/Contract Generator & client funding

- **`/projects/new`** — a 3-step generator (project details → milestones →
  review) that creates the contract and its milestones in one server action
  (`generateContract`), mirroring the DB budget trigger in validation and
  rolling the draft back on partial failure. Step indicators and focused
  inputs use **Accent `#0F3D3A`** rings; a live budget meter shows how much
  of the total is allocated. Verification targets are validated **before**
  the contract exists (client and server share `lib/verification.ts`), and
  pasted GitHub PR URLs / Figma design URLs are parsed into their fields —
  the review step shows the exact resolved target that will be matched.
- **`/contract/[projectId]`** — the public shared client agreement: **
  Background `#F5DABF`** page backdrop, **Primary `#6C151E`** document
  header band, parties/scope/milestones, escrow status badges, and a copy
  link button. Readable without an account (service-role server read; only
  that contract's data is exposed).
- **"Fund Milestone in Escrow"** — an **Accent `#0F3D3A`** CTA with smooth
  hover transitions (lift + tint + shadow). Click → `POST /api/razorpay/order`
  (amount read from the milestone row, never the client) → Razorpay Checkout
  SDK (lazy-loaded from `checkout.razorpay.com`) → `POST /api/razorpay/verify`
  checks the HMAC signature and re-fetches the payment server-side →
  `lib/escrow.ts#markMilestoneFunded` upserts `escrow_transactions` and flips
  the milestone to `funded_in_escrow` (status-guarded, so retries are
  idempotent) and activates the draft project. On success the payer (who
  needs no account) gets a **receipt**: payment + order IDs in the UI, and
  the contract page shows every milestone's payment status permanently.
  The fee model is stated plainly: no platform fee — the payout equals the
  milestone amount (standard Razorpay charges may apply).
- **Webhook** — `POST /api/razorpay/webhook` verifies
  `x-razorpay-signature` against the raw body and handles `payment.captured`
  as the authoritative (retry-safe) path; the verify route is the fast path.
- **Razorpay env** — `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
  `RAZORPAY_WEBHOOK_SECRET` (all server-only, see `.env.example`). Without
  them the pages still render; funding actions return friendly setup errors.

## Automated verification, release & payouts

- **GitHub PR webhook — `POST /api/webhooks/github`**: register it on the
  repo (content type `application/json`, same secret as
  `GITHUB_WEBHOOK_SECRET`, events: Pull requests). Payloads are verified via
  `X-Hub-Signature-256` (constant-time). On a merged PR matching a funded
  milestone's repo/owner/PR number, the milestone flips to
  `ready_for_review` (7-day countdown, same as manual submission) and the
  client dashboard shows the accent banner. `ping` is answered; non-PR
  events are acknowledged so GitHub never retries.
- **Manual PR sync — the "Check PR" button**: webhooks are optional, so a
  missed (or unconfigured) delivery must not leave a merged milestone funded
  forever. Any project member can ask the server to check the PR's real
  state via the GitHub REST API (`checkGithubPr`); when it is merged, the
  milestone performs the same flip the webhook would, written with the
  service role (the DB guard reserves verified-work transitions for trusted
  paths — a freelancer can never hand-submit verified work past its check).
- **Figma check — `POST /api/verify/figma`**: cookie-session + RLS; fetches
  the milestone's `figma_file_key` from the Figma REST API with the
  server-held `FIGMA_ACCESS_TOKEN`, optionally comparing the exact `version`
  the freelancer submitted (mismatch → 409). On success the milestone
  enters `ready_for_review` with the **5-day** auto-release timer.
- **"Approve & Release Funds"** (solid **Primary `#6C151E`**) →
  `releaseMilestone` → `lib/payouts.ts#releaseAndPayout`: Razorpay Route
  contacts → fund account (freelancer's own `upi_id`, read server-side) →
  `POST /transfers` from the captured escrow payment. The transfer carries a
  per-milestone `unique_tag`, so retries and races can never double-pay; a
  failed payout leaves the milestone in review instead of releasing unpaid.
  Projects complete automatically once every milestone is released.
- **Cron — `GET|POST /api/cron/auto-release`**: send
  `Authorization: Bearer $CRON_SECRET` (or `?secret=`). It finds every
  `ready_for_review` milestone whose `auto_release_deadline` has passed and
  runs the same payout executor — the client countdown's automatic twin.
  Recommended hourly. It supersedes the DB-only `release_due_milestones()`
  pg_cron job once payouts are enabled (that one releases without paying).
- **New env** — `GITHUB_WEBHOOK_SECRET`, `FIGMA_ACCESS_TOKEN`,
  `CRON_SECRET` (see `.env.example`).

## Disputes

- **Raising one** — either project member opens a case from a funded or
  awaiting-review milestone row (`raiseDispute` + the inline
  `components/dashboard/dispute-form.tsx`): reason (≥10 chars) + optional
  evidence link, under the member's own session. The DB triggers enforce the
  rest — one open case per milestone, fund-backed milestones only — and freeze
  the milestone and project immediately; the row shows "Dispute open — funds
  frozen pending admin review".
- **`/admin/disputes/[disputeId]`** — the operator dispute desk. Gated twice:
  `middleware.ts` redirects anonymous traffic, then the layout re-verifies the
  session against **`ADMIN_EMAILS`** (comma-separated allowlist — there is no
  admin role in the schema; see `lib/admin.ts`). Non-admins get 404.
- **Evidence inspection** — side-by-side commit diffs (GitHub PR files API,
  unified diffs parsed into aligned old|new rows, optional `GITHUB_TOKEN` for
  private repos), a **Figma preview card** (file thumbnail + version metadata
  via `FIGMA_ACCESS_TOKEN`), and the milestone scope/requirements panel — all
  rendered on **neutral Background `#F5DABF` shades** so the status tags and
  action buttons carry the color.
- **Status tags** — contrast variants of the brand pair: dispute open is
  solid **Primary `#6C151E`**, won-by-freelancer is solid **Accent
  `#0F3D3A`**, won-by-client is the accent outline variant
  (`components/status-badges.tsx#DisputeStatusBadge`).
- **Actions** — `Release to Freelancer` (solid Primary) and `Refund Client`
  (solid Accent) call `resolveDispute` (`app/actions/disputes.ts`): money
  moves first through the shared payout executors (release from the
  `disputed` state, or a Razorpay refund), then the dispute row flips
  status-guarded, then the project unfreezes (`active`/`completed`). Failures
  leave the dispute open so retries stay safe.
- **Migration** — `00002_dispute_refunded_status.sql` adds the `refunded`
  milestone status and `escrow_transactions.razorpay_refund_id`.

## Next steps

- Email notifications (invite, ready-for-review, dispute opened/resolved).
- Member-facing dispute thread (add context while a case is open — the
  policies and guards already allow it).
