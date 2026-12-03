import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const migration='supabase/migrations/20261203040100_nutrition_catalogue_metadata.sql';
describe.skipIf(!process.env.FOVYN_PGLITE_MODULE_PATH || !existsSync(migration))('nutrition catalogue additive migration', () => {
  it('preserves old data and RLS, rejects duplicate active identifiers per owner/context, preserves entry snapshots', async () => {
    const { PGlite } = await import(pathToFileURL(process.env.FOVYN_PGLITE_MODULE_PATH!).href);
    const db = new PGlite();
    const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
    try {
      await db.exec(readFileSync('scripts/planning-test-schema.sql','utf8'));
      await db.exec(`create table public.nutrition_items(id uuid primary key default gen_random_uuid(),owner_id uuid not null references profiles(id),is_test boolean not null default false,name text not null,calories numeric not null,archived_at timestamptz);
        create table public.nutrition_entries(id uuid primary key default gen_random_uuid(),owner_id uuid not null references profiles(id),is_test boolean not null default false,name text not null,calories numeric not null);
        alter table public.nutrition_items enable row level security; alter table public.nutrition_entries enable row level security;
        grant select,insert,update on nutrition_items,nutrition_entries to authenticated;
        create policy item_owner on nutrition_items to authenticated using(owner_id=auth.uid() and is_test=(private.active_data_context()='test')) with check(owner_id=auth.uid() and is_test=(private.active_data_context()='test'));
        create policy entry_owner on nutrition_entries to authenticated using(owner_id=auth.uid() and is_test=(private.active_data_context()='test')) with check(owner_id=auth.uid() and is_test=(private.active_data_context()='test'));
        create trigger item_context before insert or update of is_test on nutrition_items for each row execute function private.apply_test_provenance();
        create trigger entry_context before insert or update of is_test on nutrition_entries for each row execute function private.apply_test_provenance();
        insert into nutrition_items(owner_id,name,calories) values('${a}','Existing food',100);
        insert into nutrition_entries(owner_id,name,calories) values('${a}','Existing entry',200);`);
      await db.exec(readFileSync(migration,'utf8'));
      async function scoped(owner:string,context:string,sql:string){await db.exec('begin;set local role authenticated');try{await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)",[owner,JSON.stringify({'x-fovyn-data-context':context})]);const result=await db.query(sql);await db.exec('commit');return result.rows}catch(error){await db.exec('rollback');throw error}}
      expect(await scoped(a,'real','select name,calories::int,favourite,barcode from nutrition_items')).toEqual([{name:'Existing food',calories:100,favourite:false,barcode:null}]);
      expect(await scoped(a,'real','select name,calories::int,food_snapshot from nutrition_entries')).toEqual([{name:'Existing entry',calories:200,food_snapshot:null}]);
      const make=(owner:string,context:string,name:string,barcode='12345678')=>scoped(owner,context,`insert into nutrition_items(owner_id,name,calories,barcode,catalogue_source,external_id,basis_unit,basis_amount) values('${owner}','${name}',90,'${barcode}','openfoodfacts','ref1','g',100) returning id`);
      const item=(await make(a,'real','New item'))[0] as {id:string};
      await expect(make(a,'real','Duplicate barcode')).rejects.toThrow();
      await expect(make(a,'real','Duplicate source ID','23456789')).rejects.toThrow();
      await make(b,'real','Other owner'); await make(a,'test','Test context');
      expect(await scoped(a,'real','select * from nutrition_items')).toHaveLength(2);
      await scoped(a,'real',`insert into nutrition_entries(owner_id,name,calories,food_snapshot) values('${a}','Snapshot',90,'{"basisAmount":100,"calories":90}')`);
      await scoped(a,'real',`update nutrition_items set calories=120,archived_at=now() where id='${item.id}'`);
      expect(await scoped(a,'real',"select calories::int,food_snapshot from nutrition_entries where name='Snapshot'")).toEqual([{calories:90,food_snapshot:{basisAmount:100,calories:90}}]);
      await make(a,'real','Replacement after archive');
      expect(await scoped(b,'real','select * from nutrition_entries')).toHaveLength(0);
      expect(await scoped(a,'test','select * from nutrition_entries')).toHaveLength(0);
    } finally {await db.close();}
  },30000);
});
