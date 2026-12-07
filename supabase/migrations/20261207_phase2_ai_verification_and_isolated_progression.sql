-- =============================================================================
-- Phase 2: AI Image Verification Metadata & Isolated Child-Variant Progression RPC
-- =============================================================================
-- Extends Phase 1 Parent-Child tables with:
-- 1. `active_child_variant_id` tracking on `public.exercise_parent_slots`
-- 2. AI biomechanical verification audit columns on `public.exercise_child_variants`
-- 3. `public.get_isolated_variant_progression` SQL RPC enforcing strict `child_variant_id`
--    lookup (rejecting any `slot_*` Parent Slot IDs at the database layer).
-- =============================================================================

alter table public.exercise_parent_slots
  add column if not exists active_child_variant_id text;

update public.exercise_parent_slots
set active_child_variant_id = default_child_variant_id
where active_child_variant_id is null;

alter table public.exercise_child_variants
  add column if not exists verification_status text not null default 'legacy_default'
    check (verification_status in ('legacy_default', 'ai_verified', 'mismatch_overridden', 'manual_selection')),
  add column if not exists confidence_score numeric(4, 2)
    check (confidence_score is null or (confidence_score >= 0 and confidence_score <= 1)),
  add column if not exists detected_movement_pattern text,
  add column if not exists detected_target_muscle text,
  add column if not exists setup_cue text,
  add column if not exists ai_verification jsonb;

-- Strict Isolated Progression Lookup RPC (Throws if called with a Parent Slot ID `slot_*`)
create or replace function public.get_isolated_variant_progression(
  p_account_key text,
  p_child_variant_id text
)
returns table (
  week_number integer,
  day_index integer,
  set_number integer,
  weight numeric(8, 2),
  reps integer,
  unit text,
  rir smallint,
  done boolean,
  logged_at timestamptz
)
language plpgsql
stable
as $$
begin
  if p_child_variant_id is null or p_child_variant_id ~ '^slot_' or p_child_variant_id !~ '^var_[a-z0-9_]+__[a-z0-9_]+$' then
    raise exception 'Progression query error: "%" is not a valid Child Variant ID (var_*). Parent Slot IDs are forbidden.', coalesce(p_child_variant_id, '');
  end if;

  return query
  select
    l.week_number,
    l.day_index,
    l.set_number,
    l.weight,
    l.reps,
    l.unit,
    l.rir,
    l.done,
    l.logged_at
  from public.variant_workout_set_logs l
  where l.account_key = p_account_key
    and l.child_variant_id = p_child_variant_id
    and l.done = true
  order by l.week_number asc, l.day_index asc, l.set_number asc;
end;
$$;
