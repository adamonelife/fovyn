import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

/** Replays original goal RPC and V2.3 binding migrations in disposable PGlite.
 * The old table foundation is a narrow synthetic scaffold, not a substitute
 * for a complete hosted Supabase RLS/security audit. */
describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH)('V2.3 additive goal binding safety',()=>{
  it('retains historic goal identity, rules and tracker links; denies invalid/cross-context writes and rolls back invalid creation',async()=>{
    const {PGlite}=await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);
    const db=new PGlite();
    const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
    try{
      await db.exec(readFileSync('scripts/planning-test-schema.sql','utf8'));
      await db.exec(`alter table profiles add column timezone text not null default 'Asia/Makassar';
        alter table profiles enable row level security; grant select on profiles to authenticated;
        create policy scoped_profiles on profiles for select to authenticated using(id=auth.uid());
        alter table goals alter column id set default gen_random_uuid();
        alter table goals add column subcategory_id uuid, add column goal_kind text, add column presentation_priority text, add column negotiability text;
        create table trackers(id uuid primary key default gen_random_uuid(),owner_id uuid not null,is_test boolean not null default false,name text,module text,area_key text,subcategory_id uuid,measurement_type text,unit_key text,custom_unit text,status text default 'active');
        create table goal_rules(id uuid primary key default gen_random_uuid(),owner_id uuid not null,is_test boolean not null default false,goal_id uuid not null,measurement_type text,unit_key text,custom_unit text,target_operator text,target_min numeric,target_max numeric,period text,aggregation text,effective_from date);
        create table goal_trackers(owner_id uuid not null,is_test boolean not null default false,goal_id uuid not null,tracker_id uuid not null,primary key(goal_id,tracker_id));
        create table tracking_records(id uuid primary key default gen_random_uuid(),owner_id uuid not null,is_test boolean not null default false,tracker_id uuid not null,occurred_at timestamptz not null,deleted_at timestamptz);
        create table goal_contributions(owner_id uuid not null,is_test boolean not null default false,goal_id uuid not null,record_id uuid not null,primary key(goal_id,record_id));
        do $$declare t text;begin foreach t in array array['trackers','goal_rules','goal_trackers','tracking_records','goal_contributions'] loop
        execute format('alter table public.%I enable row level security',t);
        execute format('grant select,insert,update,delete on public.%I to authenticated',t);
        execute format('create policy scoped on public.%I to authenticated using(owner_id=auth.uid() and is_test=(private.active_data_context()=''test'')) with check(owner_id=auth.uid() and is_test=(private.active_data_context()=''test''))',t);
        execute format('create trigger test_provenance before insert or update of is_test on public.%I for each row execute function private.apply_test_provenance()',t);
        end loop;end$$;`);
      await db.exec(readFileSync('supabase/migrations/20260902104500_goal_tracker_linking.sql','utf8'));
      async function scoped(owner:string,context:string,sql:string,params:unknown[]=[]){
        await db.exec('begin;set local role authenticated');
        try{
          await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)",[owner,JSON.stringify({'x-fovyn-data-context':context})]);
          const result=await db.query(sql,params);await db.exec('commit');return result.rows as any[];
        }catch(error){await db.exec('rollback');throw error;}
      }
      const starts=(await db.query(`select (now() at time zone 'Asia/Makassar')::date::text as day`)).rows[0].day;
      const input={title:'Synthetic existing goal',area_key:'health',goal_kind:'finite',presentation_priority:'primary',negotiability:'negotiable',starts_on:starts,measurement_type:'duration',unit_key:'min',target_operator:'minimum',target_min:30,period:'week',aggregation:'sum',tracker_module:'metrics'};
      const existing=(await scoped(a,'real','select public.create_goal_bundle($1::jsonb) as id',[JSON.stringify(input)]))[0].id as string;
      const historicFingerprint=async()=>{
        const result=await db.query(`select jsonb_agg(x) as history from (select g.id,g.owner_id,g.title,g.starts_on,g.goal_kind,r.id rule_id,r.measurement_type,r.unit_key,r.target_min,t.tracker_id from goals g join goal_rules r on r.goal_id=g.id join goal_trackers t on t.goal_id=g.id where g.id=$1 order by r.id,t.tracker_id)x`,[existing]);
        return createHash('sha256').update(JSON.stringify(result.rows)).digest('hex');
      };
      const original=await historicFingerprint();
      await db.exec(readFileSync('supabase/migrations/20261204120000_goal_activity_bindings.sql','utf8'));
      expect(await historicFingerprint()).toBe(original);
      expect((await scoped(a,'real','select progress_metric,progress_category_key,progress_currency from goals where id=$1',[existing]))[0]).toEqual({progress_metric:null,progress_category_key:null,progress_currency:null});
      const bound={...input,title:'Derived reading fixture',progress_metric:'readingMinutes'};
      const derived=(await scoped(a,'real','select public.create_goal_bundle_v23($1::jsonb) as id',[JSON.stringify(bound)]))[0].id;
      expect((await scoped(a,'real','select progress_metric from goals where id=$1',[derived]))[0]).toEqual({progress_metric:'readingMinutes'});
      expect(await scoped(b,'real','select * from goals where id=$1',[derived])).toHaveLength(0);
      expect(await scoped(a,'test','select * from goals where id=$1',[derived])).toHaveLength(0);
      expect(await scoped(b,'real',`update goals set progress_metric='booksCompleted' where id=$1 returning id`,[derived])).toHaveLength(0);
      await expect(scoped(a,'real',`update goals set progress_metric=null,progress_category_key='reading' where id=$1`,[derived])).rejects.toThrow();
      await expect(scoped(a,'real',`update goals set progress_metric='notSupported' where id=$1`,[derived])).rejects.toThrow();
      await expect(scoped(a,'real',`update goals set progress_currency='IDR' where id=$1`,[derived])).rejects.toThrow();
      await expect(scoped(a,'real',`update goals set progress_metric='moneyIncome',progress_currency=null where id=$1`,[derived])).rejects.toThrow();
      await expect(scoped(a,'real','select public.create_goal_bundle_v23($1::jsonb)',[JSON.stringify({...bound,title:'Invalid fixture',progress_metric:'moneyIncome',progress_currency:'INVALID'})])).rejects.toThrow();
      expect((await db.query(`select count(*)::int n from goals where owner_id='${a}'`)).rows).toEqual([{n:2}]);
      expect((await db.query(`select count(*)::int n from goal_trackers where owner_id='${a}'`)).rows).toEqual([{n:2}]);
      expect((await db.query(`select count(*)::int n from trackers where owner_id='${a}'`)).rows).toEqual([{n:2}]);
      expect((await db.query(`select has_function_privilege('anon','public.create_goal_bundle_v23(jsonb)','execute') as permitted`)).rows).toEqual([{permitted:false}]);
      await scoped(a,'real',`update goals set progress_metric=null where id=$1`,[derived]);
      expect((await scoped(a,'real','select progress_metric from goals where id=$1',[derived]))[0]).toEqual({progress_metric:null});
      expect(await historicFingerprint()).toBe(original);
    }finally{await db.close();}
  },30000);
});
