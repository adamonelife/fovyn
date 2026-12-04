-- V2.6 schedule intent alongside existing goal/task planning; no completed data copied.
-- Single activities and repeating series share one canonical intent. Materialize only
-- touched occurrences (move, start, skip, cancel, or link to real recorded activity).
begin;

create table public.planned_activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  is_test boolean not null default false,
  category_key text not null check (length(trim(category_key)) between 1 and 120),
  option_key text not null check (length(trim(option_key)) between 1 and 200),
  route_identity text not null check (length(route_identity) between 1 and 1000),
  label text not null check (length(trim(label)) between 1 and 120),
  amount numeric not null check (amount>0 and amount<100000),
  unit text not null check (length(trim(unit)) between 1 and 50),
  starts_on date not null,
  start_time time check (start_time < time '24:00' and extract(second from start_time)=0),
  duration_minutes integer check (duration_minutes between 1 and 1440),
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekly','weekdays')),
  weekdays integer[] not null default '{}',
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,owner_id,is_test),
  check (ends_on is null or ends_on>=starts_on),
  check (recurrence <> 'none' or ends_on is null or ends_on=starts_on),
  check (weekdays <@ array[0,1,2,3,4,5,6] and array_position(weekdays,null) is null),
  check ((recurrence='weekdays' and cardinality(weekdays) between 1 and 7) or (recurrence<>'weekdays' and cardinality(weekdays)=0))
);
create index planned_activities_range_idx on public.planned_activities(owner_id,is_test,starts_on,ends_on);

create table public.planned_activity_occurrences (
  activity_id uuid not null,
  occurrence_on date not null,
  owner_id uuid not null default auth.uid(),
  is_test boolean not null default false,
  scheduled_on date not null,
  start_time time check(start_time < time '24:00' and extract(second from start_time)=0),
  duration_minutes integer check(duration_minutes between 1 and 1440),
  status text not null default 'planned' check(status in ('planned','in_progress','completed','skipped','cancelled')),
  actual_source text check(actual_source in ('weekly_activity_entries','hobby_entries','tracking_records','cardio_entries','training_sessions')),
  actual_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(activity_id,occurrence_on),
  foreign key(activity_id,owner_id,is_test) references public.planned_activities(id,owner_id,is_test) on delete cascade,
  unique(owner_id,is_test,actual_source,actual_id),
  check ((status='completed' and actual_id is not null and actual_source is not null)
      or (status<>'completed' and actual_id is null and actual_source is null))
);
create index planned_occurrences_original_idx on public.planned_activity_occurrences(owner_id,is_test,occurrence_on);
create index planned_occurrences_scheduled_idx on public.planned_activity_occurrences(owner_id,is_test,scheduled_on);

-- Validate the Quick Capture route fingerprint, not merely a client-provided label.
create or replace function private.planned_activity_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare route jsonb; expected_source text; definition text;
begin
  route:=new.route_identity::jsonb;
  if jsonb_typeof(route)<>'array' or jsonb_array_length(route)<>7 or route->>3 is distinct from new.category_key then
    raise exception using errcode='22023',message='invalid_planned_activity_route';
  end if;
  expected_source:=case route->>0 when 'weekly' then 'weekly_activity_entries' when 'hobby' then 'hobby_entries' when 'tracker' then 'tracking_records' when 'activity' then 'cardio_entries' when 'rehab' then 'training_sessions' when 'training' then null else '!invalid!' end;
  definition:=route->>2;
  if expected_source='!invalid!' or (route->>1) is distinct from expected_source
    or (route->>4) is null or (route->>4) not in ('duration','count','distance','quantity','specialized')
    or (route->>5) is null
    or (definition is not null and definition !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    or (route->>0 in ('hobby','tracker') and definition is null)
    or (route->>0 in ('weekly','rehab','training') and definition is not null)
    or (route->>0='training' and new.category_key<>'gym')
    or (route->>0='rehab' and new.category_key<>'mobility')
    or (route->>0 in ('training','rehab') and new.amount<>1)
    or (route->>4='duration' and new.amount>1440) then
    raise exception using errcode='22023',message='invalid_planned_activity_route';
  end if;
  if (select count(distinct day) from unnest(new.weekdays) day)<>cardinality(new.weekdays) then
    raise exception using errcode='22023',message='duplicate_weekday';
  end if;
  if tg_op='UPDATE' then
    -- Only the series end may be edited. One-occurrence changes use exceptions.
    if (to_jsonb(new)-'ends_on'-'updated_at') is distinct from (to_jsonb(old)-'ends_on'-'updated_at') then
      raise exception using errcode='22023',message='series_identity_is_immutable';
    end if;
    new.updated_at:=clock_timestamp();
  end if;
  return new;
end $$;

-- Invoker-only checks preserve the authoritative source's own RLS. No cross-
-- table writes, automatic merges, paid integrations or privileged credentials.
create or replace function private.planned_actual_valid(plan public.planned_activities, occurrence public.planned_activity_occurrences)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare route jsonb:=plan.route_identity::jsonb; definition uuid; tz text; valid boolean:=false;
begin
  if auth.uid() is null or plan.owner_id<>auth.uid() or plan.is_test<>(private.active_data_context()='test') or occurrence.owner_id<>plan.owner_id or occurrence.is_test<>plan.is_test then return false; end if;
  if occurrence.actual_id is null or occurrence.actual_source is null then return false; end if;
  definition:=(route->>2)::uuid;
  select coalesce(timezone,'Asia/Makassar') into tz from public.profiles where id=plan.owner_id;
  tz:=coalesce(tz,'Asia/Makassar');
  case route->>0
    when 'weekly' then
      if occurrence.actual_source<>'weekly_activity_entries' then return false; end if;
      select exists(select 1 from public.weekly_activity_entries a where a.id=occurrence.actual_id and a.owner_id=plan.owner_id and a.is_test=plan.is_test and a.deleted_at is null and a.category_key=plan.category_key and (a.occurred_at at time zone tz)::date=occurrence.scheduled_on) into valid;
    when 'hobby' then
      if occurrence.actual_source<>'hobby_entries' then return false; end if;
      select exists(select 1 from public.hobby_entries a where a.id=occurrence.actual_id and a.owner_id=plan.owner_id and a.is_test=plan.is_test and a.deleted_at is null and a.hobby_id=definition and (a.occurred_at at time zone tz)::date=occurrence.scheduled_on) into valid;
    when 'tracker' then
      if occurrence.actual_source<>'tracking_records' then return false; end if;
      select exists(select 1 from public.tracking_records a where a.id=occurrence.actual_id and a.owner_id=plan.owner_id and a.is_test=plan.is_test and a.deleted_at is null and a.tracker_id=definition and (a.occurrence_status is null or a.occurrence_status='complete') and (a.occurred_at at time zone tz)::date=occurrence.scheduled_on) into valid;
    when 'activity' then
      if occurrence.actual_source<>'cardio_entries' then return false; end if;
      select exists(select 1 from public.cardio_entries a where a.id=occurrence.actual_id and a.owner_id=plan.owner_id and a.is_test=plan.is_test and a.deleted_at is null and a.tracker_id is not distinct from definition and (definition is not null or lower(btrim(a.activity))=lower(btrim(plan.label))) and coalesce((a.occurred_at at time zone tz)::date,a.performed_on)=occurrence.scheduled_on) into valid;
    when 'training','rehab' then
      if occurrence.actual_source<>'training_sessions' then return false; end if;
      select exists(select 1 from public.training_sessions a where a.id=occurrence.actual_id and a.owner_id=plan.owner_id and a.is_test=plan.is_test and a.performed_on=occurrence.scheduled_on and ((route->>0='rehab' and a.session_type='rehab') or (route->>0='training' and a.session_type is distinct from 'rehab'))) into valid;
    else return false;
  end case;
  return valid;
end $$;

create or replace function private.planned_occurrence_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare plan public.planned_activities; included boolean;
begin
  select * into plan from public.planned_activities p where p.id=new.activity_id and p.owner_id=new.owner_id and p.is_test=new.is_test;
  if not found then raise exception using errcode='42501',message='schedule_not_accessible'; end if;
  included:=new.occurrence_on>=plan.starts_on and (case plan.recurrence when 'none' then new.occurrence_on=plan.starts_on when 'daily' then true when 'weekly' then extract(dow from new.occurrence_on)=extract(dow from plan.starts_on) when 'weekdays' then extract(dow from new.occurrence_on)::integer=any(plan.weekdays) else false end);
  if not included or (tg_op='INSERT' and plan.ends_on is not null and new.occurrence_on>plan.ends_on) then raise exception using errcode='22023',message='occurrence_not_in_series'; end if;
  if tg_op='UPDATE' then
    if row(new.activity_id,new.occurrence_on,new.owner_id,new.is_test,new.created_at) is distinct from row(old.activity_id,old.occurrence_on,old.owner_id,old.is_test,old.created_at) then raise exception using errcode='22023',message='occurrence_identity_is_immutable'; end if;
    -- Preserve valid completed links. If an actual was removed/edited, explicit
    -- reconciliation can reopen or replace the link without inventing a record.
    if old.status='completed' and private.planned_actual_valid(plan,old) and (to_jsonb(new)-'updated_at') is distinct from (to_jsonb(old)-'updated_at') then
      raise exception using errcode='22023',message='completed_occurrence_has_valid_actual';
    end if;
    new.updated_at:=clock_timestamp();
  end if;
  if new.status='completed' and not private.planned_actual_valid(plan,new) then raise exception using errcode='22023',message='recorded_activity_does_not_match_plan'; end if;
  return new;
end $$;

revoke all on function private.planned_activity_guard(), private.planned_occurrence_guard(), private.planned_actual_valid(public.planned_activities,public.planned_activity_occurrences) from public,anon;
grant execute on function private.planned_activity_guard(), private.planned_occurrence_guard(), private.planned_actual_valid(public.planned_activities,public.planned_activity_occurrences) to authenticated;

do $$
declare t text;
begin
 foreach t in array array['planned_activities','planned_activity_occurrences'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy planning_owner on public.%I for all to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',t);
  execute format('create policy planning_context on public.%I as restrictive for all to authenticated using (is_test=((select private.active_data_context())=''test'')) with check (is_test=((select private.active_data_context())=''test''))',t);
  execute format('create policy planning_test_cleanup on public.%I as restrictive for delete to authenticated using (is_test and (select private.is_super_admin()))',t);
  execute format('create trigger set_test_provenance before insert or update of is_test on public.%I for each row execute function private.apply_test_provenance()',t);
 end loop;
end $$;
-- Run after provenance trigger, including when insert requested the wrong context.
create trigger zz_planned_activity_guard before insert or update on public.planned_activities for each row execute function private.planned_activity_guard();
create trigger zz_planned_occurrence_guard before insert or update on public.planned_activity_occurrences for each row execute function private.planned_occurrence_guard();

comment on table public.planned_activities is 'Canonical scheduling intent in the existing Planning domain. No actual records or completed progress stored here.';
comment on table public.planned_activity_occurrences is 'Touched occurrences only. Actual identity links never create an activity or count as progress independently.';

-- Preserve existing cleanup RPC domains and restrictions, additive schedule cleanup only.
CREATE OR REPLACE FUNCTION public.clear_my_test_data(p_domain text DEFAULT 'all'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare uid uuid:=(select auth.uid()); t text;
begin
  if uid is null or not private.is_super_admin() then raise exception using errcode='42501',message='super_admin_required'; end if;
  if p_domain not in ('all','goals','training','nutrition','money','logs','planning') then raise exception using errcode='22023',message='invalid_test_domain'; end if;
  -- New domains participate in explicit owner-scoped Test Mode cleanup.
  -- Restrictive DELETE policies forbid deleting real rows or other owners.
  if p_domain in ('all','goals','planning') then
    delete from public.tasks where owner_id=uid and is_test;
    delete from public.goal_milestones where owner_id=uid and is_test;
  end if;
  if p_domain in ('all','planning') then
    delete from public.planned_activity_occurrences where owner_id=uid and is_test;
    delete from public.planned_activities where owner_id=uid and is_test;
    delete from public.user_plan_settings where owner_id=uid and is_test;
  end if;
  if p_domain='planning' then return; end if;
  if p_domain in ('all','training') then delete from public.recovery_side_performance where owner_id=uid and is_test;delete from public.recovery_session_responses where owner_id=uid and is_test;delete from public.training_sessions where owner_id=uid and is_test;delete from public.training_templates where owner_id=uid and is_test;delete from public.training_exercise_configurations where owner_id=uid and is_test;delete from public.training_rules where owner_id=uid and is_test;delete from public.training_exercises where owner_id=uid and is_test;end if;
  if p_domain in ('all','nutrition') then delete from public.nutrition_entries where owner_id=uid and is_test;delete from public.nutrition_items where owner_id=uid and is_test;delete from public.nutrition_targets where owner_id=uid and is_test;end if;
  if p_domain in ('all','money') then delete from public.money_transactions where owner_id=uid and is_test;delete from public.money_recurring_items where owner_id=uid and is_test;delete from public.money_budgets where owner_id=uid and is_test;delete from public.money_categories where owner_id=uid and is_test;delete from public.money_accounts where owner_id=uid and is_test;end if;
  if p_domain in ('all','goals') then delete from public.forest_test_overrides where owner_id=uid;delete from public.goals where owner_id=uid and is_test;end if;
  if p_domain in ('all','logs') then foreach t in array array['tracking_records','habit_entries','hobby_entries','notes','sleep_entries','cardio_entries','daily_roundups','periodic_reviews','routines','habits','hobbies','trackers','current_clearings','climate_periods','climate_configurations','groves','recovery_enrolments','recovery_stage_history'] loop execute format('delete from public.%I where owner_id=$1 and is_test',t) using uid;end loop;end if;
end$function$;
revoke all on function public.clear_my_test_data(text) from public,anon;
grant execute on function public.clear_my_test_data(text) to authenticated;
commit;
