-- Existing owner-scoped tables retain their RLS, Test Mode provenance and clearing.
alter table public.nutrition_items
  add column if not exists brand text,
  add column if not exists barcode text,
  add column if not exists external_id text,
  add column if not exists catalogue_source text check (catalogue_source in ('usda','openfoodfacts','custom','personal')),
  add column if not exists basis_unit text check (basis_unit in ('g','ml','serving')),
  add column if not exists basis_amount numeric check (basis_amount > 0),
  add column if not exists serving_amount numeric check (serving_amount > 0),
  add column if not exists serving_label text,
  add column if not exists favourite boolean not null default false,
  add column if not exists recipe_components jsonb check (recipe_components is null or jsonb_typeof(recipe_components) = 'array');
alter table public.nutrition_entries
  add column if not exists food_snapshot jsonb;
create unique index if not exists nutrition_items_catalogue_lookup_idx
  on public.nutrition_items(owner_id,is_test,catalogue_source,external_id)
  where archived_at is null and external_id is not null;
create unique index if not exists nutrition_items_barcode_lookup_idx
  on public.nutrition_items(owner_id,is_test,barcode)
  where archived_at is null and barcode is not null;
