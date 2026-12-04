import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { activityWindow, projectActivities, type ActivityFact, type ActivityMeasure } from './activityProjection';
import { goalSourceProgressRecords, type GoalSourceMetric } from './goalSourceProgress';
import { goalProgress, type GoalRule } from './goalsDomain';

/** This test uses only a disposable, entirely synthetic PGlite database.
 * It replays the actual historical Weekly/Reading/Nutrition migrations; the
 * historical Nutrition foundation table is a narrow synthetic scaffold.
 * No production credentials, service endpoints or personal records are used. */
describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH)('V2.3 authoritative record compatibility', () => {
  it('preserves source IDs across backdated edits, separates owner/test contexts, and consumes a planned meal only once', async () => {
    const { PGlite } = await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);
    const db = new PGlite();
    const owner = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
    try {
      await db.exec(readFileSync('scripts/planning-test-schema.sql', 'utf8'));
      await db.exec(`create table public.nutrition_entries(
        id uuid primary key, owner_id uuid not null references public.profiles(id), is_test boolean not null default false,
        entry_kind text not null,name text not null,meal_type text not null,calories numeric not null,
        protein_g numeric not null,carbs_g numeric not null,fat_g numeric not null,fibre_g numeric default 0,
        occurred_at timestamptz not null,notes text,corrected_at timestamptz,
        deleted_at timestamptz,updated_at timestamptz not null default now());
        alter table public.nutrition_entries enable row level security;
        grant select,insert,update on public.nutrition_entries to authenticated;
        create policy scoped_nutrition on public.nutrition_entries to authenticated
        using(owner_id=auth.uid() and is_test=(private.active_data_context()='test'))
        with check(owner_id=auth.uid() and is_test=(private.active_data_context()='test'));`);
      for (const file of [
        '20261119020000_weekly_reading.sql', '20261119025649_reading_library_reconciliation_metadata.sql',
        '20261119030525_reading_book_quick_status.sql', '20261119033111_nutrition_planned_meals.sql',
        '20261119033529_nutrition_plan_edit_consistency.sql',
      ]) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));

      async function scoped(user: string, context: 'real' | 'test', sql: string) {
        await db.exec('begin; set local role authenticated');
        try {
          await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)", [user, JSON.stringify({'x-fovyn-data-context':context})]);
          const result = await db.query(sql); await db.exec('commit'); return result.rows as any[];
        } catch (error) { await db.exec('rollback'); throw error; }
      }
      const read = (sql: string) => scoped(owner, 'real', sql);
      const book = (await read(`insert into reading_books(title,author,status) values('Synthetic title','Synthetic author','reading') returning id`))[0].id;
      // 15:59:59 UTC Sunday is still Sunday in Bali; 16:00 UTC begins Monday.
      const oldReading = (await read(`insert into weekly_activity_entries(category_key,amount,occurred_at,book_id,medium)
        values ('reading',15,'2020-01-05T15:59:59Z','${book}','reading') returning id`))[0].id;
      const reading = (await read(`insert into weekly_activity_entries(category_key,amount,occurred_at,book_id,medium)
        values ('reading',30,'2020-01-05T16:00:00Z','${book}','reading') returning id`))[0].id;
      const piano = (await read(`insert into weekly_activity_entries(category_key,amount,occurred_at)
        values ('piano',45,'2020-01-07T09:00:00Z') returning id`))[0].id;
      await scoped(other,'real',`insert into weekly_activity_entries(category_key,amount,occurred_at)
        values ('reading',999,'2020-01-06T00:00:00Z')`);
      await scoped(owner,'test',`insert into weekly_activity_entries(category_key,amount,occurred_at)
        values ('reading',777,'2020-01-06T00:00:00Z')`);
      const meal = (await read(`insert into nutrition_planned_meals(owner_id,meal_date,meal_type,name,calories,protein_g,carbs_g,fat_g)
        values('${owner}','2020-01-06','lunch','Synthetic meal',400,30,40,10) returning id`))[0].id;

      const weeklyRows = () => read(`select id,category_key,amount::float8,book_id,medium,
        to_char(occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as occurred_at
        from weekly_activity_entries where deleted_at is null order by id`);
      const nutritionRows = () => read(`select id,entry_kind,name,meal_type,calories::float8,protein_g::float8,carbs_g::float8,fat_g::float8,fibre_g::float8,
        to_char(occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as occurred_at,corrected_at
        from nutrition_entries where deleted_at is null order by id`);
      const bookRows = () => read(`select id,title,status,completion_date::text,record_kind from reading_books where deleted_at is null order by id`);
      const window = activityWindow('2020-01-06','2020-01-13','Asia/Makassar');
      const facts = async () => projectActivities({weekly_activity_entries:await weeklyRows(),nutrition_entries:await nutritionRows(),reading_books:await bookRows()},window);
      const measure = (rows:ActivityFact[], metric:ActivityMeasure) => rows.reduce((total,fact)=>total+(fact.measurements[metric]??0),0);
      const actual = (rows:ActivityFact[],metric:GoalSourceMetric,measurement:GoalRule['measurement_type'],unit:string,category:string|null=null) => {
        const rule:GoalRule={id:'synthetic-rule',measurement_type:measurement,unit_key:unit,custom_unit:null,target_operator:'minimum',target_min:4,target_max:null,period:'week',aggregation:'sum',effective_from:'2020-01-01',effective_to:null};
        const records=goalSourceProgressRecords({progress_metric:metric,progress_category_key:category,progress_currency:null},rule,rows);
        return goalProgress(rule,records,new Date('2020-01-12T12:00:00Z'),1,'2020-01-01',null,'Asia/Makassar').actual;
      };
      const fingerprint = async () => createHash('sha256').update(JSON.stringify({ weekly:await weeklyRows(), nutrition:await nutritionRows(), books:await bookRows() })).digest('hex');
      const original = await fingerprint();
      expect(await weeklyRows()).toHaveLength(3);
      expect(await nutritionRows()).toHaveLength(0);
      let projected=await facts();
      expect(projected).toHaveLength(2);
      expect(projected.map(fact=>fact.sourceId)).toEqual(expect.arrayContaining([reading,piano]));
      expect(projected.find(fact=>fact.sourceId===reading)).toMatchObject({identity:`weekly_activity_entries:${reading}`,dateKey:'2020-01-06'});
      expect(measure(projected,'readingMinutes')).toBe(30);
      expect(actual(projected,'readingMinutes','duration','hours')).toBe(.5);
      expect(actual(projected,'durationMinutes','duration','min','piano')).toBe(45);
      expect(actual(projected,'consumedCalories','energy','kcal')).toBe(0);
      expect(await fingerprint()).toBe(original);
      expect(await scoped(other,'real',`update weekly_activity_entries set amount=700 where id='${reading}' returning id`)).toHaveLength(0);
      await expect(scoped(other,'real',`insert into weekly_activity_entries(category_key,amount,occurred_at,book_id,medium)
        values ('reading',30,'2020-01-06T00:00Z','${book}','reading')`)).rejects.toThrow();

      // Corrections only update the source row. No duplicate modules/counters exist.
      await read(`update weekly_activity_entries set amount=45 where id='${reading}'`);
      expect((await weeklyRows()).find(row=>row.id===reading)?.amount).toBe(45);
      projected=await facts();
      expect(measure(projected,'readingMinutes')).toBe(45);
      expect(actual(projected,'readingMinutes','duration','hours')).toBe(.75);
      await read(`update weekly_activity_entries set occurred_at='2020-01-05T15:59:59Z' where id='${piano}'`);
      expect((await weeklyRows()).find(row=>row.id===piano)?.occurred_at).toBe('2020-01-05T15:59:59Z');
      expect(actual(await facts(),'durationMinutes','duration','min','piano')).toBe(0);
      await read(`update weekly_activity_entries set deleted_at=now() where id='${oldReading}'`);
      expect(await weeklyRows()).toHaveLength(2);
      // Completing a book and undoing its completion retain the same library ID.
      await read(`update reading_books set status='completed',completion_date='2020-01-09' where id='${book}'`);
      expect((await bookRows())[0]).toMatchObject({id:book,status:'completed',completion_date:'2020-01-09'});
      expect(actual(await facts(),'booksCompleted','count','count')).toBe(1);

      await read(`select nutrition_plan_action('${meal}','eat')`);
      await read(`select nutrition_plan_action('${meal}','eat')`);
      expect(await nutritionRows()).toEqual([expect.objectContaining({id:meal,calories:400,entry_kind:'meal_plan'})]);
      expect(measure(await facts(),'consumedEntries')).toBe(1);
      expect(actual(await facts(),'consumedCalories','energy','kcal')).toBe(400);
      await read(`select nutrition_plan_action('${meal}','undo')`);
      expect(await nutritionRows()).toHaveLength(0);
      expect(actual(await facts(),'consumedCalories','energy','kcal')).toBe(0);
      await read(`update reading_books set status='reading' where id='${book}'`);
      expect((await bookRows())[0]).toMatchObject({id:book,status:'reading',completion_date:null});
      expect(actual(await facts(),'booksCompleted','count','count')).toBe(0);
      expect((await db.query(`select count(*)::int as n from weekly_activity_entries`)).rows).toEqual([{n:5}]);
      expect((await db.query(`select count(*)::int as n from nutrition_entries`)).rows).toEqual([{n:1}]);
      expect((await db.query(`select count(*)::int as n from reading_books`)).rows).toEqual([{n:1}]);
    } finally { await db.close(); }
  }, 30000);
});
