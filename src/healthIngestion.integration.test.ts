import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Disposable database only. The deployed migration definitions are replayed
// against wholly synthetic data, never against a user's live Health history.
const migrations = [
  '20261119052000_health_connect_sync.sql',
  '20261119063000_health_background_sync.sql',
  '20261119222017_health_cycling_distance_prompt.sql',
  '20261119233741_health_cycling_distance_source_correction.sql',
  '20261120020046_health_active_energy_and_duration.sql',
  '20261120021341_health_cycling_distance_v2.sql',
];

describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH)('Health Connect ingestion contract', () => {
  it('reuses source identities across app installs, preserves manual values and distinguishes energy sources; partial snapshot reconciliation is not safe for concurrent writers', async () => {
    const { PGlite } = await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);
    const db = new PGlite();
    const owner = '11111111-1111-4111-8111-111111111111';
    try {
      await db.exec(readFileSync('scripts/planning-test-schema.sql', 'utf8'));
      await db.exec(`create role service_role;
        create table auth.users(id uuid primary key);
        insert into auth.users select id from public.profiles;
        create table public.training_sessions(owner_id uuid,is_test boolean,performed_on date);
        insert into public.training_sessions values('${owner}',false,'2026-11-20');`);
      for (const filename of migrations) await db.exec(readFileSync(`supabase/migrations/${filename}`, 'utf8'));

      const snapshot = {
        device_id: 'companion-fixture', device_name: 'Synthetic Android', is_primary: true,
        app_version: 'candidate', permissions: [], snapshot_fingerprint: 'fixture-fingerprint',
        window_start: '2026-11-19T16:00:00Z', window_end: '2026-11-20T16:00:00Z', sync_trigger: 'manual',
        daily: [{ date: '2026-11-20', actual_steps: 1234, active_calories: 200, total_calories: 1800 }],
        exercises: [{ source_record_id: 'synthetic-bike', data_origin: 'synthetic.health', exercise_type: 9,
          exercise_label: 'Stationary cycling', started_at: '2026-11-20T02:00:00Z', ended_at: '2026-11-20T02:30:00Z',
          duration_minutes: 30, active_duration_minutes: 20, distance_km: 4.2, active_calories: 100,
          workout_calories: 150, workout_calorie_source: 'health_connect_total_calories_burned', is_cycling: true }],
        sleep: [{ source_record_id: 'synthetic-sleep', data_origin: 'synthetic.health', started_at: '2026-11-19T16:00:00Z',
          ended_at: '2026-11-20T00:00:00Z', duration_minutes: 480, stages: { light: 250, deep: 100 } }],
        heart_rate: [],
      };
      const ingest = async (payload: typeof snapshot) => {
        const result = await db.query('select health_ingest_sync($1::uuid,$2::jsonb,false) as ingest', [owner, JSON.stringify(payload)]) as {rows: {ingest: object}[]};
        const finalized = await db.query('select health_finalize_sync($1::uuid,$2::jsonb,false,$3::jsonb) as result',
          [owner, JSON.stringify(payload), JSON.stringify(result.rows[0].ingest)]) as {rows: {result: {sync_status: string}}[]};
        return finalized.rows[0].result.sync_status;
      };
      expect(await ingest(snapshot)).toBe('success');
      expect(await ingest(snapshot)).toBe('no_changes');
      const original = (await db.query('select id from health_exercise_sessions') as {rows: {id: string}[]}).rows[0].id;
      await db.exec(`update health_exercise_sessions set distance_km=5.67,distance_source='manual',distance_manual_updated_at=now(),
        active_duration_minutes=13.08,active_duration_source='manual',active_duration_manual_updated_at=now();`);

      const unified = { ...snapshot, device_id: 'unified-fixture', sync_trigger: 'background' };
      expect(await ingest(unified)).toBe('success');
      expect(await ingest(unified)).toBe('no_changes');
      const exercise = await db.query(`select id,distance_km::float8,active_duration_minutes::float8,
        distance_source,active_duration_source,cycling_equivalent_steps,formula_version,active_calories::int,workout_calories::int
        from health_exercise_sessions where deleted_at is null`);
      expect(exercise.rows).toEqual([{ id: original, distance_km: 5.67, active_duration_minutes: 13.08,
        distance_source: 'manual', active_duration_source: 'manual', cycling_equivalent_steps: 4725,
        formula_version: 'cycle-distance-v2', active_calories: 100, workout_calories: 150 }]);
      expect((await db.query(`select actual_steps,active_calories::int,total_calories::int,cycling_equivalent_steps from health_daily_summaries`)).rows)
        .toEqual([{ actual_steps: 1234, active_calories: 200, total_calories: 1800, cycling_equivalent_steps: 4725 }]);
      expect((await db.query('select count(*)::int as n from health_sleep_sessions where deleted_at is null')).rows).toEqual([{ n: 1 }]);
      expect((await db.query('select count(*)::int as n from health_connections')).rows).toEqual([{ n: 2 }]);
      expect((await db.query('select count(*)::int as n from health_sync_cursors')).rows).toEqual([{ n: 2 }]);
      expect((await db.query('select count(*)::int as n from training_sessions')).rows).toEqual([{ n: 1 }]);
      expect((await db.query(`select has_function_privilege('authenticated','public.health_ingest_sync(uuid,jsonb,boolean)','execute') as permitted`)).rows)
        .toEqual([{ permitted: false }]);

      // Existing contract deliberately reconciles missing IDs across device IDs.
      // This demonstrates the risk and guards the documented one-writer gate.
      await ingest({ ...unified, exercises: [], sleep: [], snapshot_fingerprint: 'partial-fixture' });
      expect((await db.query('select count(*)::int as n from health_exercise_sessions where deleted_at is null')).rows).toEqual([{ n: 0 }]);
      await ingest(snapshot);
      expect((await db.query('select id,distance_km::float8,active_duration_minutes::float8 from health_exercise_sessions where deleted_at is null')).rows)
        .toEqual([{ id: original, distance_km: 5.67, active_duration_minutes: 13.08 }]);
    } finally { await db.close(); }
  }, 30000);
});
