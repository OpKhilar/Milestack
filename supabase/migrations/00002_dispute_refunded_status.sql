-- ============================================================================
-- Dispute resolution: a refunded milestone needs its own terminal status.
--
-- When an admin resolves a dispute in the client's favour the escrow payment
-- goes back to the client (Razorpay refund), so the milestone must NOT read
-- as "released" (paid out) or keep counting as locked escrow. Until now the
-- milestone_status enum had no value for that outcome.
--
-- Run with: supabase db push   (or paste into the Supabase SQL editor)
-- ============================================================================

alter type public.milestone_status add value if not exists 'refunded';

-- The refund's Razorpay id, so retries after a transient failure can be
-- distinguished from a refund that already went through.
alter table public.escrow_transactions
  add column if not exists razorpay_refund_id text;

comment on column public.escrow_transactions.razorpay_refund_id is
  'Razorpay refund id — set by the dispute-resolution refund path (service role).';

comment on column public.milestones.status is
  'pending_deposit → funded_in_escrow → ready_for_review → released; disputed freezes the row; refunded is the client-won dispute outcome (payment returned).';
