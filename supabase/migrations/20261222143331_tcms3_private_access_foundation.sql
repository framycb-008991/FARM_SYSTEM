-- Initial TCMS3 security and production-point foundation.
-- No local credentials, no default owner, no public access, no seed records.
create schema farm_private;
revoke all on schema farm_private from public, anon, authenticated, service_role;
create table farm_private.farms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(code) between 1 and 64),
  name text not null check (length(name) between 1 and 200),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table farm_private.production_points (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farm_private.farms(id),
  code text not null check (length(code) between 1 and 64),
  name text not null check (length(name) between 1 and 200),
  active boolean not null default true,
  unique (farm_id,code)
);
create table farm_private.memberships (
  identity_issuer text not null check (length(identity_issuer) between 1 and 512),
  portal_user_id uuid not null,
  state text not null default 'pending' check (state in ('pending','approved','rejected','suspended','revoked')),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  primary key (identity_issuer,portal_user_id)
);
create table farm_private.protected_owner_bindings (
  binding_kind text primary key check (binding_kind in ('module_owner','system_owner')),
  identity_issuer text not null,
  portal_user_id uuid not null,
  created_at timestamptz not null default now(),
  unique (identity_issuer,portal_user_id),
  foreign key (identity_issuer,portal_user_id) references farm_private.memberships(identity_issuer,portal_user_id)
);
create table farm_private.membership_grants (
  id uuid primary key default gen_random_uuid(),
  identity_issuer text not null,
  portal_user_id uuid not null,
  capability text not null check (length(capability) between 1 and 120),
  production_point_id uuid references farm_private.production_points(id),
  created_at timestamptz not null default now(),
  foreign key (identity_issuer,portal_user_id) references farm_private.memberships(identity_issuer,portal_user_id),
  unique nulls not distinct(identity_issuer,portal_user_id,capability,production_point_id)
);
create index membership_grants_point_idx on farm_private.membership_grants(production_point_id);
create table farm_private.access_audit (
  id uuid primary key default gen_random_uuid(),
  actor_issuer text not null,
  actor_portal_user_id uuid not null,
  action text not null,
  target_portal_user_id uuid,
  result text not null,
  reason text,
  correlation_id uuid not null,
  created_at timestamptz not null default now()
);
alter table farm_private.farms enable row level security;
alter table farm_private.production_points enable row level security;
alter table farm_private.memberships enable row level security;
alter table farm_private.protected_owner_bindings enable row level security;
alter table farm_private.membership_grants enable row level security;
alter table farm_private.access_audit enable row level security;
revoke all on all tables in schema farm_private from public, anon, authenticated, service_role;
-- An allowlisted gateway and reviewed owner bootstrap will be installed separately.
-- No browser grants or service-role bypass paths are provisioned by this migration.
