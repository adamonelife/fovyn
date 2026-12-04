-- V2.6: server-only Google OAuth connection state. No event details, access
-- tokens or planning/actual activity history are stored here. The same shared
-- backend is scoped by trusted deployment environment plus authenticated owner.
begin;
create table public.calendar_google_connections (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  environment text not null check(environment in ('alpha','development')),
  generation uuid not null,
  status text not null check(status in ('pending','exchanging','connected','disconnecting','revoked')),
  flow_state_hash text unique check(flow_state_hash is null or length(flow_state_hash)=64),
  flow_expires_at timestamptz,
  verifier_ciphertext text,
  refresh_ciphertext text,
  selected_calendar_ids text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key(owner_id,environment),
  check(cardinality(selected_calendar_ids)<=8),
  check(status not in ('pending','exchanging') or (flow_state_hash is not null and flow_expires_at is not null and verifier_ciphertext is not null and refresh_ciphertext is null)),
  check(status<>'connected' or (refresh_ciphertext is not null and flow_state_hash is null and verifier_ciphertext is null))
);
alter table public.calendar_google_connections enable row level security;
revoke all on public.calendar_google_connections from public,anon,authenticated;
grant select,insert,update,delete on public.calendar_google_connections to service_role;
-- No client RLS policy nor authenticated grant: only a server-authorized,
-- explicitly owner/environment-filtered request may return calendar metadata.
comment on table public.calendar_google_connections is 'Encrypted read-only OAuth credentials and pending state, server-only; no event cache; disabled in Test Mode.';
commit;
