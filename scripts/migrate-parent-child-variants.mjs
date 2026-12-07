#!/usr/bin/env node
/**
 * Phase 1 Data Migration CLI Script: Parent-Child Machine Variant Architecture
 *
 * Usage:
 *   node scripts/migrate-parent-child-variants.mjs --verify-seed
 *   node scripts/migrate-parent-child-variants.mjs --input 7am_gym_backup.json --output 7am_gym_backup.migrated.json
 *   node scripts/migrate-parent-child-variants.mjs --supabase [--dry-run]
 */

import fs from 'node:fs';
import path from 'node:path';
import { ensureParentChildArchitectureOnState } from '../api/parentChildMigration.js';

function parseArgs(argv) {
  const args = {
    verifySeed: false,
    supabase: false,
    dryRun: false,
    input: '',
    output: ''
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verify-seed') args.verifySeed = true;
    else if (a === '--supabase') args.supabase = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--input' && argv[i + 1]) args.input = argv[++i];
    else if (a === '--output' && argv[i + 1]) args.output = argv[++i];
  }
  return args;
}

function summarizeMigration(migrated) {
  const arch = migrated.parentChildArchitecture || {};
  const parentSlots = Object.values(arch.parentSlotsById || {});
  const childCount = parentSlots.reduce(
    (sum, slot) => sum + Object.keys(slot.childVariants || {}).length,
    0
  );
  const logs = Object.values(arch.variantWorkoutLogs || {});
  const invalidLogs = logs.filter(
    (l) => !/^var_[a-z0-9_]+__[a-z0-9_]+$/i.test(l.childVariantId) || /^slot_/i.test(l.childVariantId)
  );
  return {
    schemaVersion: arch.schemaVersion,
    parentSlotCount: parentSlots.length,
    defaultChildVariantCount: childCount,
    variantBoundSetLogsCount: logs.length,
    invalidParentBoundLogsCount: invalidLogs.length
  };
}

async function runSupabaseMigration(dryRun) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) are required for --supabase.');
  }

  const resp = await fetch(`${supabaseUrl}/rest/v1/gym_state?select=id,data,updated_at`, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`
    }
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch gym_state rows: HTTP ${resp.status}`);
  }
  const rows = await resp.json();
  let migratedRows = 0;
  for (const row of rows) {
    if (!row || !row.data || typeof row.data !== 'object') continue;
    const migratedData = ensureParentChildArchitectureOnState(row.data);
    const summary = summarizeMigration(migratedData);
    console.log(`[Row ${row.id}]`, JSON.stringify(summary));
    if (!dryRun) {
      const up = await fetch(`${supabaseUrl}/rest/v1/gym_state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([
          {
            id: row.id,
            data: migratedData,
            updated_at: new Date().toISOString()
          }
        ])
      });
      if (!up.ok) {
        throw new Error(`Failed to upsert migrated row ${row.id}: HTTP ${up.status}`);
      }
    }
    migratedRows++;
  }
  console.log(`Completed Supabase Parent-Child migration (${migratedRows} rows, dryRun=${dryRun}).`);
}

function runVerifySeed() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const seedMatch = /const\s+FRANCOIS_WEEK1_SEED_LOGS\s*=\s*(\{[\s\S]*?\});/.exec(html);
  if (!seedMatch) {
    throw new Error('Could not locate FRANCOIS_WEEK1_SEED_LOGS in index.html');
  }
  const seedLogs = JSON.parse(seedMatch[1]);
  const migrated = ensureParentChildArchitectureOnState({ workoutLogs: seedLogs });
  const summary = summarizeMigration(migrated);
  if (summary.invalidParentBoundLogsCount !== 0) {
    throw new Error('Found set logs improperly bound to a Parent Slot ID!');
  }
  console.log('Phase 1 Seed Migration Verification PASSED:', JSON.stringify(summary, null, 2));
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.supabase) {
    await runSupabaseMigration(args.dryRun);
    return;
  }
  if (args.input) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), args.input), 'utf8'));
    const payload = raw && raw.data && typeof raw.data === 'object' ? raw.data : raw;
    const migrated = ensureParentChildArchitectureOnState(payload);
    const summary = summarizeMigration(migrated);
    console.log('Migrated JSON State Summary:', JSON.stringify(summary, null, 2));
    if (!args.dryRun && args.output) {
      fs.writeFileSync(path.resolve(process.cwd(), args.output), JSON.stringify(migrated, null, 2), 'utf8');
      console.log(`Wrote migrated JSON state to ${args.output}`);
    }
    return;
  }
  runVerifySeed();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
