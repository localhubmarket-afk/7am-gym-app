-- =============================================================================
-- Phase 1: Database Restructure — Parent-Child Machine Variant Architecture
-- =============================================================================
-- 1. Establishes `public.exercise_parent_slots` (primary movement pattern + target muscle).
-- 2. Establishes `public.exercise_child_variants` nested under `parent_slot_id`
--    (specific machine / equipment type + non-destructive `machine_photo` & `video_url`).
-- 3. Establishes `public.variant_workout_set_logs` strictly bound to `child_variant_id`
--    (NEVER `parent_slot_id`), guaranteeing isolated machine progression.
-- 4. Migrates existing `public.gym_state` JSONB records into Default Child Variants
--    without deleting or overwriting original media or legacy keys.
-- =============================================================================

-- 1. PARENT SLOT TABLE (Movement Pattern & Target Muscle)
create table if not exists public.exercise_parent_slots (
  parent_slot_id text primary key check (parent_slot_id ~ '^slot_[a-z0-9_]+$'),
  legacy_exercise_id text not null unique,
  slot_name text not null,
  movement_pattern text not null,
  movement_pattern_label text not null,
  target_muscle text not null,
  secondary_muscles text[] not null default '{}',
  prescribed_sets integer not null default 3 check (prescribed_sets >= 1),
  prescribed_reps text not null default '8-12',
  rest_sec integer not null default 90 check (rest_sec >= 15),
  default_child_variant_id text not null,
  original_machine_photo text not null,
  original_video_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CHILD VARIANT TABLE (Nested Under Parent Slot; Specific Machine / Equipment)
create table if not exists public.exercise_child_variants (
  child_variant_id text primary key check (
    child_variant_id ~ '^var_[a-z0-9_]+__[a-z0-9_]+$'
    and child_variant_id !~ '^slot_'
  ),
  parent_slot_id text not null references public.exercise_parent_slots(parent_slot_id) on delete cascade,
  account_key text not null default 'global',
  user_id uuid references auth.users(id) on delete cascade,
  variant_name text not null,
  equipment_type text not null check (
    equipment_type in (
      'barbell',
      'dumbbell',
      'pin_stack_machine',
      'plate_loaded_machine',
      'cable_machine',
      'smith_machine',
      'bodyweight',
      'resistance_band',
      'cardio_machine'
    )
  ),
  equipment_label text not null,
  load_mode text not null check (
    load_mode in (
      'barbell_plates',
      'dumbbell_pair',
      'pin_stack',
      'plate_2sides',
      'cable_stack',
      'bodyweight'
    )
  ),
  gym_location text not null default 'default',
  is_default_variant boolean not null default false,
  machine_photo text not null,
  video_url text not null,
  media jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_child_variants_parent_slot
  on public.exercise_child_variants (parent_slot_id, account_key);

-- 3. HISTORICAL & LIVE SET LOGS (Strictly Bound to `child_variant_id` ONLY — Zero `parent_slot_id` Column)
create table if not exists public.variant_workout_set_logs (
  log_id uuid primary key default gen_random_uuid(),
  account_key text not null,
  user_id uuid references auth.users(id) on delete cascade,
  child_variant_id text not null references public.exercise_child_variants(child_variant_id) on delete restrict
    check (child_variant_id ~ '^var_[a-z0-9_]+__[a-z0-9_]+$' and child_variant_id !~ '^slot_'),
  week_number integer not null check (week_number >= 1),
  day_index integer not null check (day_index >= 0 and day_index <= 6),
  set_number integer not null check (set_number >= 1),
  weight numeric(8, 2) not null default 0,
  reps integer not null default 0,
  unit text not null default 'lbs' check (unit in ('lbs', 'kg')),
  rir smallint check (rir is null or (rir >= 0 and rir <= 6)),
  done boolean not null default true,
  legacy_source_key text,
  logged_at timestamptz not null default now(),
  unique (account_key, week_number, day_index, child_variant_id, set_number)
);

create index if not exists idx_variant_set_logs_lookup
  on public.variant_workout_set_logs (account_key, child_variant_id, week_number desc, day_index desc, set_number asc);

-- Enable Row-Level Security
alter table public.exercise_parent_slots enable row level security;
alter table public.exercise_child_variants enable row level security;
alter table public.variant_workout_set_logs enable row level security;

drop policy if exists "Anyone can read parent slots" on public.exercise_parent_slots;
create policy "Anyone can read parent slots"
  on public.exercise_parent_slots for select using (true);

drop policy if exists "Users read global or own child variants" on public.exercise_child_variants;
create policy "Users read global or own child variants"
  on public.exercise_child_variants for select
  using (account_key = 'global' or auth.uid() = user_id);

drop policy if exists "Users manage own child variants" on public.exercise_child_variants;
create policy "Users manage own child variants"
  on public.exercise_child_variants for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own variant set logs" on public.variant_workout_set_logs;
create policy "Users manage own variant set logs"
  on public.variant_workout_set_logs for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. SEED PROGRAMMED PARENT SLOTS & DEFAULT CHILD VARIANTS (Idempotent Upsert, Preserves Original Media)
insert into public.exercise_parent_slots (
  parent_slot_id, legacy_exercise_id, slot_name, movement_pattern, movement_pattern_label,
  target_muscle, secondary_muscles, prescribed_sets, prescribed_reps, rest_sec,
  default_child_variant_id, original_machine_photo, original_video_url
)
values
  ('slot_day1_pullups', 'day1_pullups', 'Vertical Pull-Up (Day 1 Max Effort)', 'vertical_pull', 'Vertical Pull', 'Lats & Upper Back', array['Biceps','Forearms'], 5, 'Max Reps', 90, 'var_day1_pullups__default', '/assets/machines/pullup-bar-station.jpg', 'https://youtu.be/w_yuTRQd6HA'),
  ('slot_day2_pullups', 'day2_pullups', 'Vertical Pull-Up (Day 2 Pyramid)', 'vertical_pull', 'Vertical Pull', 'Lats & Upper Back', array['Biceps','Forearms'], 5, 'Pyramid 1->Max', 60, 'var_day2_pullups__default', '/assets/machines/pullup-bar-station.jpg', 'https://youtu.be/w_yuTRQd6HA'),
  ('slot_day3_pullups', 'day3_pullups', 'Vertical Pull-Up (Day 3 Multi-Grip)', 'vertical_pull', 'Vertical Pull', 'Lats & Upper Back', array['Biceps','Brachialis'], 9, 'Training Set', 60, 'var_day3_pullups__default', '/assets/machines/pullup-bar-station.jpg', 'https://youtu.be/w_yuTRQd6HA'),
  ('slot_fri_pullups', 'fri_pullups', 'Vertical Pull-Up (Day 4 Training Sets)', 'vertical_pull', 'Vertical Pull', 'Lats & Upper Back', array['Biceps','Forearms'], 5, '6-12 / TS', 120, 'var_fri_pullups__default', '/assets/machines/pullup-bar-station.jpg', 'https://youtu.be/w_yuTRQd6HA'),
  ('slot_day5_pullups', 'day5_pullups', 'Vertical Pull-Up (Day 5 Repeat Hardest)', 'vertical_pull', 'Vertical Pull', 'Lats & Upper Back', array['Biceps','Forearms'], 5, 'Max / TS', 90, 'var_day5_pullups__default', '/assets/machines/pullup-bar-station.jpg', 'https://youtu.be/w_yuTRQd6HA'),
  ('slot_mon_bench', 'mon_bench', 'Horizontal Chest Press', 'horizontal_push', 'Horizontal Push', 'Chest', array['Anterior Deltoids','Triceps'], 3, '8-10', 150, 'var_mon_bench__default', '/assets/machines/barbell-bench-rack.jpg', 'https://youtu.be/pCGVSBk0bIQ'),
  ('slot_mon_cs_row', 'mon_cs_row', 'Chest-Supported Upper-Back Row', 'horizontal_pull', 'Horizontal Pull', 'Mid & Upper Back', array['Rear Deltoids','Biceps'], 3, '10-12', 120, 'var_mon_cs_row__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/kNvy2_9Ji2w'),
  ('slot_mon_ohp', 'mon_ohp', 'Vertical Shoulder Press', 'vertical_push', 'Vertical Push', 'Shoulders (Anterior & Lateral Deltoids)', array['Triceps','Upper Chest'], 3, '6-8', 150, 'var_mon_ohp__default', '/assets/machines/barbell-bench-rack.jpg', 'https://youtu.be/S3kYKH32VqI'),
  ('slot_mon_lat_pd', 'mon_lat_pd', 'Lat Pulldown', 'vertical_pull', 'Vertical Pull', 'Lats', array['Biceps','Teres Major'], 3, '8-10', 120, 'var_mon_lat_pd__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/AvYZZhEl7Xk'),
  ('slot_mon_cable_fly', 'mon_cable_fly', 'High-to-Low Chest Fly', 'chest_fly_adduction', 'Horizontal Adduction / Fly', 'Lower & Mid Chest', array['Anterior Deltoids'], 3, '10-15', 105, 'var_mon_cable_fly__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/JfZjng7jAKs'),
  ('slot_mon_lat_raise', 'mon_lat_raise', 'Unilateral Lateral Raise', 'shoulder_abduction_external_rotation', 'Shoulder Abduction', 'Lateral Deltoids', array['Upper Traps'], 3, '15-20', 105, 'var_mon_lat_raise__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/1muit9qEctY'),
  ('slot_mon_face_pull', 'mon_face_pull', 'Face Pull (Day 1)', 'shoulder_abduction_external_rotation', 'Scapular Retraction & External Rotation', 'Rear Deltoids & Rotator Cuff', array['Mid Traps','Rhomboids'], 2, '10', 60, 'var_mon_face_pull__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/02g7XtSRXug'),
  ('slot_tue_squat', 'tue_squat', 'Bilateral Squat', 'knee_dominant_squat', 'Knee-Dominant Squat', 'Quadriceps', array['Glutes','Adductors','Core'], 3, '8-10', 150, 'var_tue_squat__default', '/assets/machines/barbell-bench-rack.jpg', 'https://youtu.be/AWo-q7P-HZ0'),
  ('slot_tue_rdl', 'tue_rdl', 'Romanian Deadlift', 'hip_hinge', 'Hip Hinge', 'Hamstrings', array['Glutes','Spinal Erectors'], 3, '8-10', 60, 'var_tue_rdl__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/Xu4DxwKWzl4'),
  ('slot_tue_leg_ext', 'tue_leg_ext', 'Seated Leg Extension', 'knee_extension_isolation', 'Knee Extension Isolation', 'Quadriceps', array[]::text[], 3, '10-15', 60, 'var_tue_leg_ext__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/nIalczfM8es'),
  ('slot_tue_lunges', 'tue_lunges', 'Quad-Focused Walking Lunge', 'unilateral_leg', 'Unilateral Knee-Dominant Lunge', 'Quadriceps', array['Glutes','Calves'], 3, '8-10 / leg', 120, 'var_tue_lunges__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/JB20RuTOaFc'),
  ('slot_tue_calf', 'tue_calf', 'Straight-Leg Standing Calf Raise', 'plantarflexion_calf', 'Straight-Knee Plantarflexion', 'Calves (Gastrocnemius)', array['Soleus'], 3, '10-15', 90, 'var_tue_calf__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/q2Eigaa9dKU'),
  ('slot_tue_side_plank', 'tue_side_plank', 'Side Plank Isometric Hold', 'anti_extension_isometric_core', 'Lateral Core Stabilization', 'Obliques & Lateral Core', array['Gluteus Medius'], 2, '30s / side', 60, 'var_tue_side_plank__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/o4LGPtKjbhU'),
  ('slot_thu_inc_db', 'thu_inc_db', 'Low Incline Chest Press', 'incline_push', 'Incline Push', 'Upper Chest', array['Anterior Deltoids','Triceps'], 3, '8-10', 150, 'var_thu_inc_db__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/kpzUeELReEA'),
  ('slot_thu_mid_fly', 'thu_mid_fly', 'Seated Mid-Chest Fly', 'chest_fly_adduction', 'Horizontal Adduction / Fly', 'Mid Chest', array['Anterior Deltoids'], 3, '10-15', 105, 'var_thu_mid_fly__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/Y8E3dHNsSTU'),
  ('slot_thu_flat_db', 'thu_flat_db', 'Flat Chest Press (Dumbbell Slot)', 'horizontal_push', 'Horizontal Push', 'Chest', array['Triceps','Anterior Deltoids'], 3, '8-10', 120, 'var_thu_flat_db__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/g14dhC5KYBM'),
  ('slot_thu_db_lat', 'thu_db_lat', 'Bilateral Lateral Raise', 'shoulder_abduction_external_rotation', 'Shoulder Abduction', 'Lateral Deltoids', array['Upper Traps'], 3, '15-20', 105, 'var_thu_db_lat__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/zcO3sgAeLA0'),
  ('slot_thu_oh_ext', 'thu_oh_ext', 'Overhead Triceps Extension', 'elbow_extension', 'Overhead Elbow Extension', 'Triceps (Long Head)', array[]::text[], 3, '10-15', 105, 'var_thu_oh_ext__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://www.youtube.com/watch?v=7yoTblFCUQM'),
  ('slot_thu_pushdown', 'thu_pushdown', 'Triceps Cable Pushdown', 'elbow_extension', 'Elbow Extension', 'Triceps (Lateral & Medial Heads)', array[]::text[], 3, '8-10', 105, 'var_thu_pushdown__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/MlfCS_7ZLXA'),
  ('slot_fri_lat_row', 'fri_lat_row', 'Lat-Focused Horizontal Row', 'horizontal_pull', 'Horizontal Pull', 'Lats', array['Mid Back','Biceps'], 3, '10-12', 120, 'var_fri_lat_row__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/ZaEnZ47cDTk'),
  ('slot_fri_rear_row', 'fri_rear_row', 'Wide-Grip Rear Delt Row', 'horizontal_pull', 'Wide-Elbow Horizontal Pull', 'Rear Deltoids & Upper Back', array['Rhomboids','Mid Traps'], 3, '12-15', 105, 'var_fri_rear_row__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/k9G7BykDD4o'),
  ('slot_fri_inc_curl', 'fri_inc_curl', 'Incline Biceps Curl', 'elbow_flexion', 'Stretched-Position Elbow Flexion', 'Biceps (Long Head)', array['Forearms'], 3, '8-10', 105, 'var_fri_inc_curl__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/3D56VDVkQnM'),
  ('slot_fri_hammer', 'fri_hammer', 'Neutral-Grip Hammer Curl', 'elbow_flexion', 'Neutral-Grip Elbow Flexion', 'Brachialis & Brachioradialis', array['Biceps'], 3, '8-10', 105, 'var_fri_hammer__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/OrGL-ymYREg'),
  ('slot_fri_face_pull', 'fri_face_pull', 'Face Pull (Day 4)', 'shoulder_abduction_external_rotation', 'Scapular Retraction & External Rotation', 'Rear Deltoids & Rotator Cuff', array['Mid Traps','Rhomboids'], 2, '10', 60, 'var_fri_face_pull__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://youtu.be/02g7XtSRXug'),
  ('slot_sat_deadlift', 'sat_deadlift', 'Floor Deadlift', 'hip_hinge', 'Hip Hinge', 'Posterior Chain (Glutes & Hamstrings)', array['Spinal Erectors','Lats','Forearms'], 3, '6-8', 150, 'var_sat_deadlift__default', '/assets/machines/barbell-bench-rack.jpg', 'https://youtu.be/JL1tJTEmxfw'),
  ('slot_sat_bss', 'sat_bss', 'Bulgarian Split Squat', 'unilateral_leg', 'Unilateral Split Squat', 'Glutes & Quadriceps', array['Adductors','Core'], 3, '8-10 / leg', 60, 'var_sat_bss__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/sqadB2rroz0'),
  ('slot_sat_hip_thrust', 'sat_hip_thrust', 'Hip Thrust', 'hip_thrust_bridge', 'Hip Thrust / Glute Bridge', 'Glutes', array['Hamstrings','Core'], 3, '10-15', 120, 'var_sat_hip_thrust__default', '/assets/machines/barbell-bench-rack.jpg', 'https://youtu.be/_vBMijiZoxE'),
  ('slot_sat_leg_curl', 'sat_leg_curl', 'Hamstring Leg Curl', 'knee_flexion_isolation', 'Knee Flexion Isolation', 'Hamstrings', array['Gastrocnemius'], 3, '10-15', 105, 'var_sat_leg_curl__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/aYy3alWRDmk'),
  ('slot_sat_abduction', 'sat_abduction', 'Hip Abduction', 'hip_abduction', 'Hip Abduction', 'Gluteus Medius & Upper Glutes', array['TFL'], 3, '12', 60, 'var_sat_abduction__default', '/assets/machines/resistance-bands.jpg', 'https://youtu.be/CA0ALPgTkxw'),
  ('slot_sat_seated_calf', 'sat_seated_calf', 'Bent-Knee Seated Calf Raise', 'plantarflexion_calf', 'Bent-Knee Plantarflexion', 'Calves (Soleus)', array['Gastrocnemius'], 3, '8-10', 60, 'var_sat_seated_calf__default', '/assets/machines/seated-leg-press-curl.jpg', 'https://youtu.be/2TkLMol2bCo'),
  ('slot_cable_ab_crunch', 'cable_ab_crunch', 'Weighted Spinal Flexion Crunch', 'spinal_flexion_core', 'Weighted Spinal Flexion', 'Abdominals (Rectus Abdominis)', array['Obliques'], 3, '10-15', 90, 'var_cable_ab_crunch__default', '/assets/machines/cable-lat-pulldown.jpg', 'https://www.youtube.com/watch?v=aBd6T01PBqw'),
  ('slot_wed_dead_bug', 'wed_dead_bug', 'Dynamic Mobility & Dead Bug', 'anti_extension_isometric_core', 'Anti-Extension Core & Mobility', 'Deep Core & Hip Stabilizers', array['Shoulders'], 2, '5-8 / side', 60, 'var_wed_dead_bug__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/WHE90NWlCKI'),
  ('slot_sun_cardio', 'sun_cardio', 'Active Recovery / Zone 2 Cardio', 'mobility_recovery', 'Aerobic Recovery & Mobility', 'Cardiovascular & Full-Body Recovery', array[]::text[], 1, '10-15 min', 60, 'var_sun_cardio__default', '/assets/machines/chest-shoulder-press.jpg', 'https://youtu.be/WHE90NWlCKI')
on conflict (parent_slot_id) do nothing;

-- Populate Default Child Variants directly from Parent Slot original media without altering original columns
insert into public.exercise_child_variants (
  child_variant_id,
  parent_slot_id,
  account_key,
  variant_name,
  equipment_type,
  equipment_label,
  load_mode,
  is_default_variant,
  machine_photo,
  video_url,
  media
)
select
  ps.default_child_variant_id,
  ps.parent_slot_id,
  'global',
  ps.slot_name || ' (Default)',
  case
    when ps.legacy_exercise_id in ('mon_bench', 'mon_ohp', 'tue_squat', 'sat_deadlift', 'sat_hip_thrust') then 'barbell'
    when ps.legacy_exercise_id in ('mon_cs_row', 'tue_rdl', 'tue_lunges', 'tue_calf', 'thu_inc_db', 'thu_flat_db', 'thu_db_lat', 'fri_inc_curl', 'fri_hammer', 'sat_bss', 'sat_seated_calf') then 'dumbbell'
    when ps.legacy_exercise_id in ('tue_leg_ext', 'sat_leg_curl') then 'pin_stack_machine'
    when ps.legacy_exercise_id in ('mon_lat_pd', 'mon_cable_fly', 'mon_lat_raise', 'mon_face_pull', 'thu_mid_fly', 'thu_oh_ext', 'thu_pushdown', 'fri_lat_row', 'fri_rear_row', 'fri_face_pull', 'cable_ab_crunch') then 'cable_machine'
    when ps.legacy_exercise_id = 'sat_abduction' then 'resistance_band'
    when ps.legacy_exercise_id = 'sun_cardio' then 'cardio_machine'
    else 'bodyweight'
  end,
  ps.slot_name,
  case
    when ps.legacy_exercise_id in ('mon_bench', 'mon_ohp', 'tue_squat', 'sat_deadlift', 'sat_hip_thrust') then 'barbell_plates'
    when ps.legacy_exercise_id in ('mon_cs_row', 'tue_rdl', 'tue_lunges', 'tue_calf', 'thu_inc_db', 'thu_flat_db', 'thu_db_lat', 'fri_inc_curl', 'fri_hammer', 'sat_bss', 'sat_seated_calf') then 'dumbbell_pair'
    when ps.legacy_exercise_id in ('tue_leg_ext', 'sat_leg_curl') then 'pin_stack'
    when ps.legacy_exercise_id in ('mon_lat_pd', 'mon_cable_fly', 'mon_lat_raise', 'mon_face_pull', 'thu_mid_fly', 'thu_oh_ext', 'thu_pushdown', 'fri_lat_row', 'fri_rear_row', 'fri_face_pull', 'cable_ab_crunch') then 'cable_stack'
    else 'bodyweight'
  end,
  true,
  ps.original_machine_photo,
  ps.original_video_url,
  jsonb_build_object(
    'machinePhoto', ps.original_machine_photo,
    'videoUrl', ps.original_video_url,
    'originalMediaPreserved', true
  )
from public.exercise_parent_slots ps
on conflict (child_variant_id) do nothing;

-- 5. IDEMPOTENT DATA MIGRATION FUNCTION FOR EXISTING `public.gym_state` HISTORICAL LOGS
create or replace function public.migrate_gym_state_to_parent_child_v1()
returns integer
language plpgsql
as $$
declare
  rec record;
  kv record;
  m text[];
  v_week integer;
  v_day integer;
  v_ex_id text;
  v_set integer;
  v_child_id text;
  v_weight numeric(8, 2);
  v_reps integer;
  v_unit text;
  v_done boolean;
  v_migrated_rows integer := 0;
begin
  if to_regclass('public.gym_state') is null then
    return 0;
  end if;

  for rec in
    select id, data
    from public.gym_state
    where data is not null and jsonb_typeof(data) = 'object'
  loop
    if rec.data ? 'workoutLogs' and jsonb_typeof(rec.data -> 'workoutLogs') = 'object' then
      for kv in
        select key, value
        from jsonb_each(rec.data -> 'workoutLogs')
      loop
        if jsonb_typeof(kv.value) <> 'object' then
          continue;
        end if;

        m := regexp_matches(kv.key, '^w(\d+)_(\d+)_([a-z0-9_]+)_(\d+)$', 'i');
        if m is not null then
          v_week := greatest(1, m[1]::integer);
          v_day := greatest(0, least(6, m[2]::integer));
          v_ex_id := lower(m[3]);
          v_set := greatest(1, m[4]::integer);
        else
          m := regexp_matches(kv.key, '^(\d+)_([a-z0-9_]+)_(\d+)$', 'i');
          if m is null then
            continue;
          end if;
          v_week := 1;
          v_day := greatest(0, least(6, m[1]::integer));
          v_ex_id := lower(m[2]);
          v_set := greatest(1, m[3]::integer);
        end if;

        -- Ensure ad-hoc exercise has a Parent Slot & Default Child Variant before FK insert
        v_child_id := coalesce(
          nullif(kv.value ->> 'childVariantId', ''),
          'var_' || v_ex_id || '__default'
        );

        insert into public.exercise_parent_slots (
          parent_slot_id, legacy_exercise_id, slot_name, movement_pattern, movement_pattern_label,
          target_muscle, default_child_variant_id, original_machine_photo, original_video_url
        )
        values (
          'slot_' || v_ex_id,
          v_ex_id,
          initcap(replace(v_ex_id, '_', ' ')),
          'horizontal_push',
          'Programmed Movement',
          'Target Muscle',
          'var_' || v_ex_id || '__default',
          '/assets/machines/chest-shoulder-press.jpg',
          'https://youtu.be/WHE90NWlCKI'
        )
        on conflict (parent_slot_id) do nothing;

        insert into public.exercise_child_variants (
          child_variant_id, parent_slot_id, account_key, variant_name,
          equipment_type, equipment_label, load_mode, is_default_variant,
          machine_photo, video_url, media
        )
        select
          v_child_id,
          'slot_' || v_ex_id,
          'global',
          ps.slot_name || ' (Default)',
          'pin_stack_machine',
          ps.slot_name,
          'pin_stack',
          true,
          ps.original_machine_photo,
          ps.original_video_url,
          jsonb_build_object(
            'machinePhoto', ps.original_machine_photo,
            'videoUrl', ps.original_video_url,
            'originalMediaPreserved', true
          )
        from public.exercise_parent_slots ps
        where ps.parent_slot_id = 'slot_' || v_ex_id
        on conflict (child_variant_id) do nothing;

        v_weight := coalesce(nullif(regexp_replace(coalesce(kv.value ->> 'weight', '0'), '[^0-9.\-]', '', 'g'), '')::numeric, 0);
        v_reps := coalesce(nullif(regexp_replace(coalesce(kv.value ->> 'reps', '0'), '[^0-9]', '', 'g'), '')::integer, 0);
        v_unit := case when lower(coalesce(kv.value ->> 'unit', 'lbs')) = 'kg' then 'kg' else 'lbs' end;
        v_done := coalesce((kv.value ->> 'done')::boolean, false);

        insert into public.variant_workout_set_logs (
          account_key, child_variant_id, week_number, day_index, set_number,
          weight, reps, unit, done, legacy_source_key
        )
        values (
          rec.id, v_child_id, v_week, v_day, v_set,
          v_weight, v_reps, v_unit, v_done, kv.key
        )
        on conflict (account_key, week_number, day_index, child_variant_id, set_number) do nothing;

        v_migrated_rows := v_migrated_rows + 1;
      end loop;
    end if;
  end loop;

  return v_migrated_rows;
end;
$$;

-- Execute migration immediately if `public.gym_state` already exists
select public.migrate_gym_state_to_parent_child_v1();
