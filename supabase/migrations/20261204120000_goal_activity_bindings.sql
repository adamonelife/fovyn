-- Opt-in authoritative progress. Existing goals and contribution history remain unchanged.
alter table public.goals
  add column if not exists progress_metric text,
  add column if not exists progress_category_key text,
  add column if not exists progress_currency text;

alter table public.goals add constraint goals_progress_binding_valid check (
  (progress_metric is null and progress_category_key is null and progress_currency is null)
  or (progress_metric is not null and progress_metric in ('trainingCount','trainingDurationMinutes','rehabCount','rehabDurationMinutes','readingMinutes','booksCompleted','activityCount','durationMinutes','distanceKm','consumedCalories','proteinGrams','carbohydrateGrams','fatGrams','fibreGrams','consumedEntries','sleepMinutes','measuredSteps','cyclingEquivalentSteps','moneyIncome','moneyExpense','moneyTransferIn')
    and (progress_category_key is null or progress_metric in ('activityCount','durationMinutes','distanceKm'))
    and case when progress_metric in ('moneyIncome','moneyExpense','moneyTransferIn') then coalesce(progress_currency ~ '^[A-Z]{3}$',false) else progress_currency is null end)
);

-- Reuse the existing transactional goal creation path, including its owner/RLS and tracker compatibility.
-- A legacy tracker is retained to permit reversible conversion back to explicit manual progress.
create or replace function public.create_goal_bundle_v23(p_input jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_goal uuid;
begin
  v_goal := public.create_goal_bundle(p_input);
  update public.goals set progress_metric=nullif(p_input->>'progress_metric',''),
    progress_category_key=nullif(p_input->>'progress_category_key',''),
    progress_currency=nullif(p_input->>'progress_currency','')
    where id=v_goal and owner_id=auth.uid();
  return v_goal;
end; $$;
revoke execute on function public.create_goal_bundle_v23(jsonb) from public, anon;
grant execute on function public.create_goal_bundle_v23(jsonb) to authenticated;
