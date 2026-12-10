-- ============================================================================
-- Write guards — close the loopholes RLS alone cannot.
--
-- RLS decides WHO can touch a row; these triggers decide WHAT they can do to
-- it. Without them, any project member (or invitee) could, via the Supabase
-- REST API with their own session:
--   • set a milestone's status straight to 'released' (bypassing the payout),
--   • edit the amount / PR number / Figma key of a FUNDED milestone,
--   • delete a funded milestone (cascading its escrow transaction away),
--   • rewrite a project's total_amount or swap the freelancer after signing,
--   • change their own users.role / users.email,
--   • open disputes on released milestones or edit a resolved dispute.
--
-- All guards are no-ops for trusted server paths: the service role, webhooks,
-- the cron job and pg_cron run with auth.uid() IS NULL, so every guard
-- passes through for them. Client-session writes (cookie auth) are guarded.
--
-- Run with: supabase db push   (or paste into the Supabase SQL editor)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- milestones: insert / update / delete guards
-- ----------------------------------------------------------------------------

-- Members may only INSERT milestones in their default pending_deposit state.
create or replace function public.milestones_insert_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.status <> 'pending_deposit' then
    raise exception 'New milestones must start as "pending_deposit".';
  end if;
  return new;
end;
$$;

create trigger milestones_insert_guard
  before insert on public.milestones
  for each row execute function public.milestones_insert_guard();

create or replace function public.milestones_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Service role / cron / pg_cron: fully trusted.
  if auth.uid() is null then
    return new;
  end if;

  if new.project_id is distinct from old.project_id then
    raise exception 'A milestone cannot move to another contract.';
  end if;

  -- Terms lock the moment money is in escrow.
  if old.status <> 'pending_deposit' and (
       new.amount is distinct from old.amount
    or new.verification_type is distinct from old.verification_type
    or new.github_repo_owner is distinct from old.github_repo_owner
    or new.github_repo_name is distinct from old.github_repo_name
    or new.github_pr_number is distinct from old.github_pr_number
    or new.figma_file_key is distinct from old.figma_file_key
  ) then
    raise exception 'Milestone terms are locked once funds are in escrow.';
  end if;

  -- Status transitions a member may perform:
  --   funded_in_escrow → ready_for_review  (manual_review milestones only:
  --                                         submit work; GitHub PR / Figma
  --                                         milestones flip only via trusted
  --                                         server paths — webhook, Check-PR
  --                                         action, Figma verify route — so a
  --                                         freelancer can never bypass the
  --                                         verification the client funded)
  --   ready_for_review → released          (the project's CLIENT only: approval;
  --                                         production goes through the payout
  --                                         executor, the service-role fallback
  --                                         for local dev is the RLS path)
  --   * → disputed                          (only via an open dispute case)
  -- Everything else (funding, refunds, payouts) is server-side only, and a
  -- freelancer can never mark their own work released.
  if new.status is distinct from old.status then
    if new.status = 'ready_for_review' and old.status = 'funded_in_escrow' then
      if new.verification_type = 'manual_review' then
        null; -- allowed for any member
      else
        raise exception 'Verified work (GitHub PR / Figma) is submitted by its automated check, not manually.';
      end if;
    elsif new.status = 'released' and old.status = 'ready_for_review' and exists (
      select 1 from public.projects p
      where p.id = new.project_id and p.client_id = auth.uid()
    ) then
      null; -- client approval
    elsif new.status = 'disputed' and exists (
      select 1 from public.disputes d
      where d.milestone_id = new.id and d.status = 'open'
    ) then
      null; -- freeze triggered by the disputes table itself
    else
      raise exception 'This milestone status change must go through the escrow flow.';
    end if;
  end if;

  -- The review timer can only start as part of the submit transition above —
  -- a member can never push a deadline forward on their own.
  if (
       new.auto_release_deadline is distinct from old.auto_release_deadline
    or new.submitted_at is distinct from old.submitted_at
  ) and not (old.status = 'funded_in_escrow' and new.status = 'ready_for_review') then
    raise exception 'The review timer can only start when work is submitted for review.';
  end if;

  return new;
end;
$$;

create trigger milestones_update_guard
  before update on public.milestones
  for each row execute function public.milestones_update_guard();

-- Members may only delete milestones that were never funded (contract-editing
-- / rollback). Deleting a funded milestone would cascade its escrow
-- transaction away — the money record must outlive any session.
create or replace function public.milestones_delete_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and old.status <> 'pending_deposit' then
    raise exception 'Only unfunded milestones can be deleted.';
  end if;
  return old;
end;
$$;

create trigger milestones_delete_guard
  before delete on public.milestones
  for each row execute function public.milestones_delete_guard();

-- ----------------------------------------------------------------------------
-- projects: the contract itself is immutable except for invite acceptance
-- ----------------------------------------------------------------------------

create or replace function public.projects_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new; -- trusted server paths (funding activation, completion, admin)
  end if;

  -- RLS already forces freelancer_id = auth.uid() on INSERT, but the invitee
  -- UPDATE policy carries no such check — pin the parties and the money.
  if new.freelancer_id is distinct from old.freelancer_id then
    raise exception 'The freelancer on a contract cannot be changed.';
  end if;
  if new.total_amount is distinct from old.total_amount then
    raise exception 'The contract budget cannot be changed after creation.';
  end if;
  if new.client_email is distinct from old.client_email then
    raise exception 'The invited client email cannot be changed.';
  end if;

  -- client_id: exactly one move is allowed — the invitee claims their seat.
  if new.client_id is distinct from old.client_id then
    if not (old.client_id is null and new.client_id = auth.uid()) then
      raise exception 'Only the invited client can accept, and the client cannot be changed afterwards.';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'disputed' and exists (
      select 1 from public.disputes d
      join public.milestones m on m.id = d.milestone_id
      where m.project_id = new.id and d.status = 'open'
    ) then
      null; -- freeze set by the disputes table itself
    elsif new.status = 'active' and old.status = 'draft'
          and new.client_id = auth.uid() and old.client_id is null then
      null; -- invite acceptance
    else
      raise exception 'Project status changes must go through the escrow flow.';
    end if;
  end if;

  return new;
end;
$$;

create trigger projects_update_guard
  before update on public.projects
  for each row execute function public.projects_update_guard();

-- ----------------------------------------------------------------------------
-- users: a session may edit contact/payout details, never identity
-- ----------------------------------------------------------------------------

create or replace function public.users_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new; -- service role (admin fixes, OAuth callback role stamping)
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.created_at <> old.created_at then
    raise exception 'Only your name, GitHub username, UPI ID and role label can be edited.';
  end if;

  -- Role is not a privilege boundary here (admin is the ADMIN_EMAILS
  -- allowlist; RLS is project-membership based), but it still drives which
  -- dashboard a user lands on. The OAuth callback stamps it from the role
  -- the user chose at signup — which also lives in their auth metadata — so
  -- allow a change only when it mirrors the session's own metadata claim.
  if new.role <> old.role
     and new.role <> (auth.jwt() -> 'user_metadata' ->> 'role')::public.user_role then
    raise exception 'Your role can only be set to the role chosen at sign-up.';
  end if;

  if new.upi_id is distinct from old.upi_id
     and new.upi_id is not null
     and new.upi_id !~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$' then
    raise exception 'Invalid UPI ID — expected a VPA like name@bank.';
  end if;

  return new;
end;
$$;

create trigger users_update_guard
  before update on public.users
  for each row execute function public.users_update_guard();

-- ----------------------------------------------------------------------------
-- disputes: one open case per milestone, only fund-backed milestones, frozen
-- history
-- ----------------------------------------------------------------------------

create unique index if not exists disputes_one_open_per_milestone
  on public.disputes (milestone_id) where status = 'open';

-- A dispute can only be opened on work whose money is actually at stake.
create or replace function public.disputes_insert_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.milestone_status;
begin
  select status into v_status from public.milestones where id = new.milestone_id;
  if v_status is null then
    raise exception 'Milestone not found.';
  end if;
  if v_status not in ('funded_in_escrow', 'ready_for_review') then
    raise exception 'Disputes can only be raised on milestones that are funded or awaiting review.';
  end if;
  return new;
end;
$$;

create trigger disputes_insert_guard
  before insert on public.disputes
  for each row execute function public.disputes_insert_guard();

-- Members may add context to an OPEN dispute only — reason and evidence.
-- Status / raiser / milestone binding are server-side (service role).
create or replace function public.disputes_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.milestone_id is distinct from old.milestone_id
     or new.raised_by_id is distinct from old.raised_by_id
     or new.status is distinct from old.status
     or new.created_at is distinct from old.created_at
     or new.reason is distinct from old.reason and old.status <> 'open' then
    raise exception 'Members may only add context (reason / evidence) to an open dispute.';
  end if;
  return new;
end;
$$;

create trigger disputes_update_guard
  before update on public.disputes
  for each row execute function public.disputes_update_guard();
