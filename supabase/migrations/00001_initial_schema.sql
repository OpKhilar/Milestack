-- ============================================================================
-- Code & Design Escrow Platform — initial schema
-- Run with: supabase db push   (or paste into the Supabase SQL editor)
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
create type public.user_role         as enum ('freelancer', 'client');
create type public.project_status    as enum ('draft', 'active', 'completed', 'disputed');
create type public.milestone_status  as enum ('pending_deposit', 'funded_in_escrow', 'ready_for_review', 'released', 'disputed');
create type public.verification_type as enum ('github_pr', 'figma_approval', 'manual_review');
create type public.escrow_status     as enum ('locked', 'released', 'refunded');
create type public.dispute_status    as enum ('open', 'resolved_freelancer', 'resolved_client');

-- ----------------------------------------------------------------------------
-- users — profile rows keyed to auth.users
-- ----------------------------------------------------------------------------
create table public.users (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           text not null unique,
  role            public.user_role not null,
  full_name       text,
  github_username text,
  upi_id          text,
  created_at      timestamptz not null default now()
);

comment on table public.users is 'Profile for each auth.users row; role drives RLS visibility.';

-- Auto-create a profile whenever an auth user signs up.
-- Sign-up metadata: { "role": "freelancer" | "client", "full_name": "..." }
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email, role, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'role', 'freelancer')::public.user_role,
    new.raw_user_meta_data ->> 'full_name'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- projects
-- ----------------------------------------------------------------------------
create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 3 and 200),
  description   text,
  freelancer_id uuid not null references public.users (id) on delete restrict,
  client_email  text,
  client_id     uuid references public.users (id) on delete set null,
  total_amount  numeric(12,2) not null check (total_amount >= 0),
  status        public.project_status not null default 'draft',
  created_at    timestamptz not null default now(),
  constraint project_has_parties check (freelancer_id is distinct from client_id)
);

create index projects_freelancer_idx on public.projects (freelancer_id);
create index projects_client_idx     on public.projects (client_id);
create index projects_status_idx     on public.projects (status);

-- ----------------------------------------------------------------------------
-- milestones
-- ----------------------------------------------------------------------------
create table public.milestones (
  id                    uuid primary key default gen_random_uuid(),
  project_id            uuid not null references public.projects (id) on delete cascade,
  title                 text not null check (char_length(title) between 3 and 200),
  amount                numeric(12,2) not null check (amount > 0),
  status                public.milestone_status not null default 'pending_deposit',
  verification_type     public.verification_type not null default 'manual_review',
  github_repo_owner     text,
  github_repo_name      text,
  github_pr_number      integer check (github_pr_number > 0),
  figma_file_key        text,
  submitted_at          timestamptz,
  auto_release_deadline timestamptz,
  created_at            timestamptz not null default now()
);

create index milestones_project_idx    on public.milestones (project_id);
create index milestones_status_idx     on public.milestones (status);
create index milestones_deadline_idx   on public.milestones (auto_release_deadline)
  where status = 'ready_for_review';

-- Milestones may never sum to more than the project's total amount.
create or replace function public.enforce_milestone_budget()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_total numeric(12,2);
  v_spent numeric(12,2);
begin
  select p.total_amount into v_total
  from public.projects p where p.id = new.project_id;

  select coalesce(sum(m.amount), 0) into v_spent
  from public.milestones m
  where m.project_id = new.project_id
    and m.id <> new.id
    and m.status <> 'disputed';

  if v_spent + new.amount > v_total then
    raise exception 'Milestone amounts (%) exceed project total (%)',
      v_spent + new.amount, v_total;
  end if;

  return new;
end;
$$;

create trigger milestones_budget_check
  before insert or update of amount, project_id on public.milestones
  for each row execute function public.enforce_milestone_budget();

-- ----------------------------------------------------------------------------
-- escrow_transactions — written by the Razorpay webhook (service role)
-- ----------------------------------------------------------------------------
create table public.escrow_transactions (
  id                    uuid primary key default gen_random_uuid(),
  milestone_id          uuid not null references public.milestones (id) on delete cascade,
  razorpay_order_id     text not null unique,
  razorpay_payment_id   text,
  razorpay_transfer_id  text,
  amount                numeric(12,2) not null check (amount > 0),
  status                public.escrow_status not null default 'locked',
  created_at            timestamptz not null default now()
);

create index escrow_transactions_milestone_idx on public.escrow_transactions (milestone_id);
create index escrow_transactions_status_idx    on public.escrow_transactions (status);

-- ----------------------------------------------------------------------------
-- disputes
-- ----------------------------------------------------------------------------
create table public.disputes (
  id           uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references public.milestones (id) on delete cascade,
  raised_by_id uuid not null references public.users (id) on delete restrict,
  reason       text not null check (char_length(reason) >= 10),
  evidence_url text,
  status       public.dispute_status not null default 'open',
  created_at   timestamptz not null default now()
);

create index disputes_milestone_idx on public.disputes (milestone_id);
create index disputes_raised_by_idx on public.disputes (raised_by_id);
create index disputes_status_idx    on public.disputes (status);

-- Opening a dispute freezes the milestone and the whole project.
create or replace function public.handle_dispute_opened()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status <> 'open') then
    update public.milestones set status = 'disputed' where id = new.milestone_id;
    update public.projects
      set status = 'disputed'
      where id = (select project_id from public.milestones where id = new.milestone_id)
        and status <> 'disputed';
  end if;
  return new;
end;
$$;

create trigger disputes_opened
  after insert or update on public.disputes
  for each row execute function public.handle_dispute_opened();

-- ----------------------------------------------------------------------------
-- RLS helpers (security definer avoids recursive policy evaluation)
-- ----------------------------------------------------------------------------
create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and (p.freelancer_id = auth.uid() or p.client_id = auth.uid())
  );
$$;

create or replace function public.is_milestone_member(p_milestone_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1
    from public.milestones m
    join public.projects p on p.id = m.project_id
    where m.id = p_milestone_id
      and (p.freelancer_id = auth.uid() or p.client_id = auth.uid())
  );
$$;

revoke execute on function public.is_project_member(uuid)  from public, anon;
revoke execute on function public.is_milestone_member(uuid) from public, anon;
grant  execute on function public.is_project_member(uuid)  to authenticated, service_role;
grant  execute on function public.is_milestone_member(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------
alter table public.users             enable row level security;
alter table public.projects          enable row level security;
alter table public.milestones        enable row level security;
alter table public.escrow_transactions enable row level security;
alter table public.disputes          enable row level security;

-- users ------------------------------------------------------------------
create policy "users_select_self_or_counterparty"
  on public.users for select
  to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.projects p
      where (p.freelancer_id = auth.uid() and p.client_id = users.id)
         or (p.client_id     = auth.uid() and p.freelancer_id = users.id)
    )
  );

create policy "users_update_self"
  on public.users for update
  to authenticated
  using  (id = auth.uid())
  with check (id = auth.uid());

create policy "users_delete_self"
  on public.users for delete
  to authenticated
  using (id = auth.uid());

-- projects ---------------------------------------------------------------
create policy "projects_select_member"
  on public.projects for select
  to authenticated
  using (freelancer_id = auth.uid() or client_id = auth.uid());

create policy "projects_insert_own_freelancer"
  on public.projects for insert
  to authenticated
  with check (freelancer_id = auth.uid());

create policy "projects_update_member"
  on public.projects for update
  to authenticated
  using (freelancer_id = auth.uid() or client_id = auth.uid())
  with check (freelancer_id = auth.uid() or client_id = auth.uid());

create policy "projects_delete_owner_draft"
  on public.projects for delete
  to authenticated
  using (freelancer_id = auth.uid() and status = 'draft');

-- Invitees: before accepting, a client may see and accept ONLY the project
-- they were invited to by email — nothing else.
create policy "projects_select_invitee"
  on public.projects for select
  to authenticated
  using (client_id is null and client_email = auth.email());

create policy "projects_update_invitee"
  on public.projects for update
  to authenticated
  using (client_id is null and client_email = auth.email())
  with check (client_id = auth.uid() and client_email = auth.email());

-- milestones -------------------------------------------------------------
create policy "milestones_select_member"
  on public.milestones for select
  to authenticated
  using (public.is_project_member(project_id));

create policy "milestones_insert_member"
  on public.milestones for insert
  to authenticated
  with check (public.is_project_member(project_id));

create policy "milestones_update_member"
  on public.milestones for update
  to authenticated
  using (public.is_project_member(project_id))
  with check (public.is_project_member(project_id));

create policy "milestones_delete_member"
  on public.milestones for delete
  to authenticated
  using (public.is_project_member(project_id));

-- escrow_transactions ----------------------------------------------------
-- Members can READ escrow state; all writes come from the Razorpay webhook
-- using the service role (which bypasses RLS) — money never moves from the client.
create policy "escrow_select_member"
  on public.escrow_transactions for select
  to authenticated
  using (public.is_milestone_member(milestone_id));

-- disputes ---------------------------------------------------------------
create policy "disputes_select_member_or_raiser"
  on public.disputes for select
  to authenticated
  using (raised_by_id = auth.uid() or public.is_milestone_member(milestone_id));

create policy "disputes_insert_member"
  on public.disputes for insert
  to authenticated
  with check (raised_by_id = auth.uid() and public.is_milestone_member(milestone_id));

-- Resolution happens server-side (service role); members may add info only
-- while a dispute is still open.
create policy "disputes_update_member_open"
  on public.disputes for update
  to authenticated
  using (status = 'open' and public.is_milestone_member(milestone_id))
  with check (status = 'open' and public.is_milestone_member(milestone_id));

-- ----------------------------------------------------------------------------
-- Grants (RLS is the gate; grants make sure authenticated clients can reach the tables)
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Background job: auto-release approved milestones whose review window elapsed.
-- Schedule with pg_cron (Supabase Dashboard → Database → Extensions):
--   select cron.schedule('auto-release-milestones', '0 * * * *',
--     $$select public.release_due_milestones()$$);
-- ----------------------------------------------------------------------------
create or replace function public.release_due_milestones()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  released_count integer;
begin
  with released as (
    update public.milestones
    set status = 'released'
    where status = 'ready_for_review'
      and auto_release_deadline is not null
      and auto_release_deadline <= now()
    returning id, project_id
  )
  select count(*) into released_count from released;

  -- Mark projects completed when every milestone is released.
  update public.projects p
  set status = 'completed'
  where p.status = 'active'
    and not exists (
      select 1 from public.milestones m
      where m.project_id = p.id and m.status <> 'released'
    );

  return released_count;
end;
$$;

grant execute on function public.release_due_milestones() to service_role;
