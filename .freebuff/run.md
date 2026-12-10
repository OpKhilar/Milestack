# Run doc — MileStack (Next.js App Router)

## 1. Reproduce uncommitted artifacts

- **Environment file**: copy `.env.local` from the main checkout at
  `C:\Users\khila\OneDrive\Documents\Escrow Web App` (this thread's workspace
  may be a different worktree — copy, never symlink, so per-worktree values
  such as ports can be adapted). If the main checkout has no `.env.local`,
  copy `.env.example` → `.env.local` and fill values; with no env file at all
  the app still runs and renders friendly "connect Supabase" setup alerts
  instead of crashing.
  - No secret values are recorded in this doc — see `.env.example` for the
    variable names (Supabase URL/keys, Razorpay keys, GITHUB_WEBHOOK_SECRET,
    FIGMA_ACCESS_TOKEN, CRON_SECRET, ADMIN_EMAILS).
- **Dependencies**: `npm install` (project package manager: npm; lockfile
  present). Skip when `node_modules/` already exists and matches the
  lockfile.
- **Database**: apply `supabase/migrations/00001_initial_schema.sql`,
  `00002_dispute_refunded_status.sql`, `00003_write_guards.sql` in order
  against your Supabase project (`supabase db push`). Not needed to view the
  landing page or the unconfigured-state alerts.

## 2. Run the server

- Port: `npm run dev` → `next dev`. The project's default is 3000, but in
  this environment Next binds to the port supplied via `PORT` (observed:
  **54514**). Always take the real port from the "Local:" line in the server
  log and register that URL; to force one, pass `npm run dev -- -p <port>`.
- Start detached on Windows (PowerShell):

  ```powershell
  powershell -NoProfile -Command "(Start-Process -FilePath 'npm.cmd' -ArgumentList 'run','dev' -RedirectStandardOutput '<log>.out' -RedirectStandardError '<log>.err' -WindowStyle Hidden -PassThru).Id"
  ```

  stdout and stderr must use **different** files. Confirm the pid survives:
  `powershell -NoProfile -Command "Get-Process -Id <pid>"`, then poll the URL
  from the log's "Local:" line until it answers before registering the
  preview. (The `-PassThru` pid is a `cmd.exe` root — if the detach command
  times out before printing it, find it via:
  `Get-CimInstance Win32_Process -Filter "Name='cmd.exe'"` and match the
  `npm.cmd run dev` command line.)
- Stop by killing that exact pid (never by name pattern).
