import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Disposable SQL fixture only; never points at hosted Supabase.
describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH)('meal-plan SQL integrity', () => {
  it('isolates owners and contexts, keeps planned meals out of intake, and makes eat/undo/re-eat idempotent', async () => {
    const { PGlite } = await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);
    const db = new PGlite();
    const a = '11111111-1111-4111-8111-111111111111';
    const b = '22222222-2222-4222-8222-222222222222';
    try {
      await db.exec(readFileSync('scripts/planning-test-schema.sql', 'utf8'));
      await db.exec(`create table public.nutrition_entries(
        id uuid primary key, owner_id uuid not null references public.profiles(id), is_test boolean not null default false,
        entry_kind text not null,name text not null,meal_type text not null,calories numeric not null,
        protein_g numeric not null,carbs_g numeric not null,fat_g numeric not null,occurred_at timestamptz not null,notes text,
        deleted_at timestamptz,updated_at timestamptz not null default now());
        alter table public.nutrition_entries enable row level security;
        grant select,insert,update on public.nutrition_entries to authenticated;
        create policy entries_owner_context on public.nutrition_entries to authenticated
        using(owner_id=auth.uid() and is_test=(private.active_data_context()='test'))
        with check(owner_id=auth.uid() and is_test=(private.active_data_context()='test'));`);
      for (const migration of ['20261119033111_nutrition_planned_meals','20261119033529_nutrition_plan_edit_consistency']) {
        await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, 'utf8'));
      }
      async function scoped(owner: string, context: string, sql: string) {
        await db.exec('begin;set local role authenticated');
        try {
          await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)", [owner,JSON.stringify({'x-fovyn-data-context':context})]);
          const result = await db.query(sql); await db.exec('commit'); return result.rows;
        } catch (error) { await db.exec('rollback'); throw error; }
      }
      const meal = (await scoped(a,'real',`insert into nutrition_planned_meals(owner_id,meal_date,meal_type,name,calories,protein_g,carbs_g,fat_g) values('${a}','2020-01-06','lunch','Fixture meal',400,30,40,10) returning id`))[0] as {id: string};
      const invoke = (action:string, owner=a, context='real') => scoped(owner,context,`select public.nutrition_plan_action('${meal.id}','${action}')`);
      const intake = () => scoped(a,'real',`select count(*)::int as entries, coalesce(sum(calories),0)::int as calories from nutrition_entries where deleted_at is null`);
      expect(await intake()).toEqual([{entries:0,calories:0}]);
      expect(await scoped(b,'real','select * from nutrition_planned_meals')).toHaveLength(0);
      expect(await scoped(a,'test','select * from nutrition_planned_meals')).toHaveLength(0);
      await expect(invoke('eat',b)).rejects.toThrow();
      await expect(invoke('eat',a,'test')).rejects.toThrow();
      await invoke('skip'); expect(await intake()).toEqual([{entries:0,calories:0}]);
      await invoke('undo'); await invoke('eat'); await invoke('eat');
      expect(await intake()).toEqual([{entries:1,calories:400}]);
      await expect(invoke('skip')).rejects.toThrow();
      await invoke('undo'); expect(await intake()).toEqual([{entries:0,calories:0}]);
      await scoped(a,'real',`select public.nutrition_plan_edit('${meal.id}','2020-01-06','lunch','Revised fixture',500,35,50,12,'One serving')`);
      await invoke('eat'); expect(await intake()).toEqual([{entries:1,calories:500}]);
      expect(await scoped(b,'real','select * from nutrition_entries')).toHaveLength(0);
      expect(await scoped(a,'test','select * from nutrition_entries')).toHaveLength(0);
    } finally { await db.close(); }
  },30000);
});
