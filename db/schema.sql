-- JotBox core schema
-- Idempotent DDL: safe to run on every deploy or manually.

create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  password_hash text,
  google_sub text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_email_not_blank check (length(trim(email)) > 3),
  constraint users_name_length check (length(name) <= 80)
);

-- Accounts created through Google have no password until they ask for a reset.
alter table users alter column password_hash drop not null;
alter table users add column if not exists google_sub text;

create index if not exists users_email_lower_idx on users (lower(email));
create unique index if not exists users_google_sub_idx on users (google_sub) where google_sub is not null;

create table if not exists auth_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  user_agent text,
  ip text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint auth_sessions_expiry check (expires_at > created_at)
);

create index if not exists auth_sessions_user_idx on auth_sessions (user_id);
create index if not exists auth_sessions_expiry_idx on auth_sessions (expires_at);

create table if not exists captures (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  title text not null default 'Untitled session',
  kind text not null check (kind in ('meeting', 'seminar', 'lecture', 'voice')),
  status text not null check (status in ('live', 'processing', 'ready', 'failed')),
  duration_sec double precision not null default 0 check (duration_sec >= 0),
  scratch text not null default '',
  transcript jsonb not null default '[]'::jsonb,
  notes jsonb,
  has_audio boolean not null default false,
  error text,
  created_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint captures_title_length check (length(title) <= 200),
  constraint captures_scratch_length check (length(scratch) <= 200000)
);

create index if not exists captures_user_created_idx on captures (user_id, created_at desc);
create index if not exists captures_user_updated_idx on captures (user_id, updated_at desc);

create table if not exists auth_attempts (
  id bigserial primary key,
  kind text not null,
  key text not null,
  created_at timestamptz not null default now()
);

create index if not exists auth_attempts_lookup_idx on auth_attempts (kind, key, created_at desc);

-- Organisational memory: tenants, departments, roles, meeting-level access and audit.

create table if not exists organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references users(id) on delete cascade,
  retention_days integer not null default 365 check (retention_days between 30 and 3650),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organisations_name_length check (length(trim(name)) between 1 and 120)
);

create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint departments_name_length check (length(trim(name)) between 1 and 80),
  unique (id, org_id)
);

create unique index if not exists departments_org_name_idx on departments (org_id, lower(name));

create table if not exists org_members (
  org_id uuid not null references organisations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'manager', 'member')),
  department_id uuid,
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id),
  foreign key (department_id, org_id) references departments(id, org_id) on delete set null
);

create index if not exists org_members_user_idx on org_members (user_id);

alter table captures add column if not exists org_id uuid references organisations(id) on delete cascade;
alter table captures add column if not exists department_id uuid references departments(id) on delete set null;
alter table captures add column if not exists visibility text not null default 'private'
  check (visibility in ('private', 'department', 'organisation'));
alter table captures add column if not exists sensitivity text not null default 'standard'
  check (sensitivity in ('standard', 'confidential'));

create index if not exists captures_org_created_idx on captures (org_id, created_at desc) where org_id is not null;

create table if not exists capture_grants (
  capture_id uuid not null references captures(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  granted_by uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (capture_id, user_id)
);

create index if not exists capture_grants_user_idx on capture_grants (user_id);

create table if not exists audit_events (
  id bigserial primary key,
  org_id uuid not null references organisations(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  action text not null,
  capture_id uuid references captures(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists audit_events_org_created_idx on audit_events (org_id, created_at desc);

alter table captures add column if not exists participants jsonb not null default '[]'::jsonb;
alter table captures add column if not exists live jsonb;

create table if not exists capture_share_links (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures(id) on delete cascade,
  created_by uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  token_hint text not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  views integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists capture_share_links_capture_idx on capture_share_links (capture_id, created_at desc);
create index if not exists capture_share_links_token_idx on capture_share_links (token_hash);

-- Billing: Paystack plans, one live subscription per person, and webhook receipts.

create table if not exists billing_plans (
  provider text not null default 'paystack',
  plan_key text not null default 'pro',
  code text not null,
  currency text not null default 'NGN',
  amount integer not null check (amount > 0),
  interval text not null default 'monthly',
  created_at timestamptz not null default now(),
  primary key (provider, plan_key)
);

create table if not exists billing_subscriptions (
  user_id uuid primary key references users(id) on delete cascade,
  provider text not null default 'paystack',
  plan_key text not null default 'pro',
  plan_code text,
  subscription_code text,
  email_token text,
  status text not null default 'active'
    check (status in ('active', 'attention', 'non-renewing', 'cancelled', 'completed')),
  currency text not null default 'NGN',
  amount integer not null default 0 check (amount >= 0),
  interval text not null default 'monthly',
  customer_code text,
  reference text,
  next_payment_at timestamptz,
  started_at timestamptz not null default now(),
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);

create unique index if not exists billing_subscriptions_code_idx
  on billing_subscriptions (provider, subscription_code)
  where subscription_code is not null;

create index if not exists billing_subscriptions_status_idx
  on billing_subscriptions (status, next_payment_at);

create table if not exists billing_events (
  id text primary key,
  provider text not null default 'paystack',
  event text not null,
  reference text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists billing_events_created_idx on billing_events (created_at desc);

insert into schema_migrations (version)
values ('003_share_and_live')
on conflict (version) do nothing;

insert into schema_migrations (version)
values ('004_billing')
on conflict (version) do nothing;

-- Listening minutes are metered by a server-set timestamp, so a client cannot
-- move its usage into another month by changing created_at.
alter table captures add column if not exists recorded_at timestamptz;
update captures set recorded_at = created_at where recorded_at is null;
alter table captures alter column recorded_at set default now();
alter table captures alter column recorded_at set not null;
create index if not exists captures_user_recorded_idx on captures (user_id, recorded_at);

insert into schema_migrations (version)
values ('005_usage_metering')
on conflict (version) do nothing;

-- Payments are written down twice: once from the browser return, once from the
-- Paystack webhook. The unique reference makes the second write a no-op, and a
-- server-clamped period stops a stale or replayed event from extending Pro.
alter table billing_subscriptions add column if not exists current_period_start timestamptz;
alter table billing_subscriptions add column if not exists current_period_end timestamptz;
alter table billing_subscriptions add column if not exists last_event_at timestamptz;
alter table billing_subscriptions add column if not exists last_event_id text;
alter table billing_subscriptions add column if not exists last_reconciled_at timestamptz;
alter table billing_subscriptions add column if not exists provider_updated_at timestamptz;

update billing_subscriptions
   set current_period_start = coalesce(current_period_start, started_at),
       current_period_end = coalesce(current_period_end, next_payment_at);

create table if not exists billing_checkouts (
  reference text primary key,
  user_id uuid not null references users(id) on delete cascade,
  idempotency_key text,
  amount integer not null check (amount > 0),
  currency text not null default 'NGN',
  status text not null default 'creating'
    check (status in ('creating', 'open', 'paid', 'failed', 'expired')),
  authorization_url text,
  plan_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists billing_checkouts_open_idx
  on billing_checkouts (user_id)
  where status in ('creating', 'open');

create unique index if not exists billing_checkouts_idempotency_idx
  on billing_checkouts (user_id, idempotency_key)
  where idempotency_key is not null;

create table if not exists billing_transactions (
  provider text not null default 'paystack',
  reference text not null,
  user_id uuid not null references users(id) on delete cascade,
  plan_code text,
  subscription_code text,
  status text not null,
  amount integer not null check (amount >= 0),
  currency text not null default 'NGN',
  channel text,
  paid_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (provider, reference)
);

create index if not exists billing_transactions_user_idx
  on billing_transactions (user_id, created_at desc);

alter table billing_events add column if not exists event_at timestamptz;
alter table billing_events add column if not exists user_id uuid;
alter table billing_events add column if not exists applied boolean not null default false;
alter table billing_events add column if not exists ignored_reason text;

insert into schema_migrations (version)
values ('006_billing_hardening')
on conflict (version) do nothing;

-- Listening minutes live in their own ledger. Deleting a capture clears its
-- notes and audio, but never refunds minutes that were already spent.
create table if not exists usage_ledger (
  user_id uuid not null references users(id) on delete cascade,
  capture_id uuid not null,
  seconds integer not null default 0 check (seconds >= 0),
  recorded_at timestamptz not null default now(),
  primary key (user_id, capture_id)
);

create index if not exists usage_ledger_user_recorded_idx on usage_ledger (user_id, recorded_at);

insert into usage_ledger (user_id, capture_id, seconds, recorded_at)
select c.user_id, c.id, greatest(0, ceil(c.duration_sec))::int, c.recorded_at
  from captures c
 where c.duration_sec > 0
on conflict (user_id, capture_id) do nothing;

insert into schema_migrations (version)
values ('007_usage_ledger')
on conflict (version) do nothing;

create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists users_set_updated_at on users;
create trigger users_set_updated_at
before update on users
for each row execute function set_updated_at();

drop trigger if exists captures_set_updated_at on captures;
create trigger captures_set_updated_at
before update on captures
for each row execute function set_updated_at();

drop trigger if exists organisations_set_updated_at on organisations;
create trigger organisations_set_updated_at
before update on organisations
for each row execute function set_updated_at();

drop trigger if exists billing_subscriptions_set_updated_at on billing_subscriptions;
create trigger billing_subscriptions_set_updated_at
before update on billing_subscriptions
for each row execute function set_updated_at();

insert into schema_migrations (version)
values ('001_initial')
on conflict (version) do nothing;

insert into schema_migrations (version)
values ('002_org_memory')
on conflict (version) do nothing;

-- Password recovery. Raw tokens are emailed once and never stored; only the
-- SHA-256 hash is kept. A used or expired token can never be replayed.
create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists password_resets_user_idx on password_resets (user_id, created_at desc);
create index if not exists password_resets_expiry_idx on password_resets (expires_at);

-- Private enterprise onboarding invites. The link is issued by an operator
-- after a deal is agreed, sent by email, and is never linked from the app.
create table if not exists enterprise_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  company text not null,
  contact_email text not null,
  contact_name text not null default '',
  seats integer not null default 5 check (seats between 5 and 10000),
  price_usd integer not null default 25 check (price_usd > 0),
  notes text not null default '',
  checklist jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opened_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references users(id) on delete set null,
  revoked_at timestamptz,
  constraint enterprise_invites_company_length check (length(trim(company)) between 1 and 120),
  constraint enterprise_invites_contact_length check (length(trim(contact_email)) between 3 and 254),
  constraint enterprise_invites_notes_length check (length(notes) <= 4000)
);

create index if not exists enterprise_invites_contact_idx on enterprise_invites (lower(contact_email), created_at desc);
create index if not exists enterprise_invites_expiry_idx on enterprise_invites (expires_at);

insert into schema_migrations (version)
values ('008_recovery_and_enterprise_onboarding')
on conflict (version) do nothing;

-- Calendar and Jira connections. OAuth state is single use and short lived.
-- Access and refresh tokens are stored encrypted with AES-256-GCM using
-- INTEGRATIONS_ENCRYPTION_KEY, never in plain text.
create table if not exists integration_oauth_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('google', 'outlook', 'jira')),
  state_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists integration_oauth_states_user_idx on integration_oauth_states (user_id, created_at desc);
create index if not exists integration_oauth_states_expiry_idx on integration_oauth_states (expires_at);

create table if not exists integration_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null check (provider in ('google', 'outlook', 'jira')),
  account_label text not null default '',
  external_id text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  access_token text not null,
  refresh_token text not null default '',
  scope text not null default '',
  token_type text not null default 'Bearer',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists integration_connections_provider_idx on integration_connections (provider, updated_at desc);

-- One row per action item sent to an external tracker. The unique key makes a
-- retry safe, so a network timeout cannot create a second Jira issue.
create table if not exists integration_handoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  session_id uuid not null references captures(id) on delete cascade,
  action_id text not null,
  provider text not null default 'jira' check (provider in ('jira')),
  external_key text not null,
  external_url text not null,
  created_at timestamptz not null default now(),
  unique (user_id, provider, session_id, action_id)
);

create index if not exists integration_handoffs_session_idx on integration_handoffs (user_id, session_id, created_at desc);

insert into schema_migrations (version)
values ('009_integrations')
on conflict (version) do nothing;

-- The dashboard role is chosen during guided setup. A null role means the
-- person has not finished setup yet, so the app sends them to it once.
alter table users add column if not exists dashboard_role text;
alter table users add column if not exists onboarded_at timestamptz;

insert into schema_migrations (version)
values ('010_dashboard_roles')
on conflict (version) do nothing;

-- Referral partners earn a share of Pro payments from the people they send.
-- The slug is public in the referral link. The dashboard token is only stored
-- as a hash, so reading the table cannot produce a working partner link.
create table if not exists referral_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$'),
  email text not null default '',
  commission_bp integer not null default 2000 check (commission_bp between 0 and 10000),
  access_token_hash text not null unique,
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table users add column if not exists referral_partner_id uuid references referral_partners(id) on delete set null;
alter table users add column if not exists referred_at timestamptz;
create index if not exists users_referral_partner_idx on users (referral_partner_id, created_at desc);

create table if not exists referral_payouts (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references referral_partners(id) on delete cascade,
  amount integer not null check (amount > 0),
  currency text not null default 'NGN',
  paid_at timestamptz not null default now(),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists referral_payouts_partner_idx on referral_payouts (partner_id, paid_at desc);

insert into schema_migrations (version)
values ('011_referrals')
on conflict (version) do nothing;

-- A renewal reminder is claimed before it is sent. The primary key makes a
-- retried or overlapping cron safe: one reminder per person per billing period.
create table if not exists billing_reminders (
  user_id uuid not null references users(id) on delete cascade,
  kind text not null default 'renewal' check (kind in ('renewal')),
  period_end timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, period_end)
);

create index if not exists billing_reminders_sent_idx on billing_reminders (kind, sent_at desc);

-- Founder check-ins go out once per account.
create table if not exists founder_outreach (
  user_id uuid primary key references users(id) on delete cascade,
  sent_at timestamptz not null default now(),
  subject text not null default ''
);

insert into schema_migrations (version)
values ('012_lifecycle_email')
on conflict (version) do nothing;

-- Async note jobs, reserved listening time, server-side audio and retrieval
-- chunks. A reservation is claimed before a recording starts, so a person who
-- is already out of minutes is refused before a provider is paid to listen.
alter table organisations add column if not exists plan text not null default 'free'
  check (plan in ('free', 'pro', 'enterprise'));
alter table organisations add column if not exists pool_seconds integer
  check (pool_seconds is null or pool_seconds >= 0);

create table if not exists usage_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  capture_id uuid not null,
  org_id uuid references organisations(id) on delete cascade,
  seconds integer not null check (seconds >= 0),
  status text not null default 'active' check (status in ('active', 'settled', 'released', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '6 hours',
  settled_at timestamptz
);

create unique index if not exists usage_reservations_active_capture_idx
  on usage_reservations (user_id, capture_id) where status = 'active';
create index if not exists usage_reservations_scope_idx
  on usage_reservations (user_id, status, expires_at);
create index if not exists usage_reservations_org_idx
  on usage_reservations (org_id, status, expires_at) where org_id is not null;

create table if not exists ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  capture_id uuid not null,
  kind text not null default 'notes' check (kind in ('notes')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempt integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index if not exists ai_jobs_queue_idx on ai_jobs (status, created_at);
create index if not exists ai_jobs_user_created_idx on ai_jobs (user_id, created_at desc);

alter table captures add column if not exists audio_key text;
alter table captures add column if not exists audio_content_type text;
alter table captures add column if not exists audio_bytes bigint
  check (audio_bytes is null or audio_bytes >= 0);
alter table captures add column if not exists audio_deleted_at timestamptz;
-- A document is stored as a hidden capture so the same chunking, retrieval and
-- citation code can serve it. The library and shared-meeting views skip these.
alter table captures add column if not exists is_document boolean not null default false;

create table if not exists org_documents (
  capture_id uuid primary key references captures(id) on delete cascade,
  org_id uuid not null references organisations(id) on delete cascade,
  owner_id uuid not null references users(id) on delete cascade,
  filename text not null,
  mime_type text not null,
  bytes integer not null default 0 check (bytes >= 0),
  text_chars integer not null default 0 check (text_chars >= 0),
  created_at timestamptz not null default now()
);

create index if not exists org_documents_org_idx on org_documents (org_id, created_at desc);

create table if not exists memory_chunks (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures(id) on delete cascade,
  org_id uuid not null references organisations(id) on delete cascade,
  department_id uuid references departments(id) on delete set null,
  owner_id uuid not null references users(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  speaker text not null default '',
  start_sec double precision not null default 0 check (start_sec >= 0),
  end_sec double precision not null default 0 check (end_sec >= 0),
  text text not null check (length(text) > 0),
  tsv tsvector generated always as (to_tsvector('simple', text)) stored,
  embedding jsonb,
  embedding_model text,
  created_at timestamptz not null default now(),
  unique (capture_id, chunk_index)
);

create index if not exists memory_chunks_capture_idx on memory_chunks (capture_id);
create index if not exists memory_chunks_org_idx on memory_chunks (org_id, created_at desc);
create index if not exists memory_chunks_tsv_idx on memory_chunks using gin (tsv);

-- pgvector is optional. A managed Postgres role may not be allowed to install
-- extensions, so the block is best effort and retrieval falls back to tsvector
-- and in-process cosine similarity when it is absent.
do $$
begin
  begin
    create extension if not exists vector;
  exception when others then
    null;
  end;
  if exists (select 1 from pg_extension where extname = 'vector') then
    execute 'alter table memory_chunks add column if not exists embedding_vector vector(1536)';
    execute 'create index if not exists memory_chunks_embedding_idx on memory_chunks using hnsw (embedding_vector vector_cosine_ops)';
  end if;
end
$$;

insert into schema_migrations (version)
values ('013_async_rag_storage')
on conflict (version) do nothing;

-- Names, acronyms and project words that readers keep getting wrong. Only the
-- enterprise router sends these to Scribe as keyterms.
create table if not exists org_glossary (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  term text not null check (char_length(term) between 2 and 50),
  weight integer not null default 0,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists org_glossary_term_idx on org_glossary (org_id, lower(term));
create index if not exists org_glossary_org_idx on org_glossary (org_id, weight desc, created_at desc);

-- Decisions and actions pulled from finished notes. Open actions feed the
-- follow-up suggestions in the memory chat and the next meeting setup.
create table if not exists meeting_insights (
  id uuid primary key default gen_random_uuid(),
  capture_id uuid not null references captures(id) on delete cascade,
  org_id uuid not null references organisations(id) on delete cascade,
  owner_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('decision', 'action')),
  text text not null check (char_length(text) > 0),
  owner_label text not null default '',
  due_date date,
  status text not null default 'open' check (status in ('open', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meeting_insights_org_idx
  on meeting_insights (org_id, status, due_date nulls last, created_at desc);
create index if not exists meeting_insights_capture_idx on meeting_insights (capture_id);

insert into schema_migrations (version)
values ('014_org_documents')
on conflict (version) do nothing;

insert into schema_migrations (version)
values ('015_stt_routing_insights')
on conflict (version) do nothing;

-- Study exchange for student accounts. A group is joined with a six-character
-- code; items are snapshots, so editing the original note later never changes
-- what a classmate already has.
create table if not exists study_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  code char(6) not null unique,
  created_by uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists study_group_members (
  group_id uuid not null references study_groups(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists study_group_members_user_idx
  on study_group_members (user_id, joined_at desc);

create table if not exists study_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references study_groups(id) on delete cascade,
  author_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('note', 'quiz', 'cards')),
  title text not null check (char_length(title) <= 160),
  source_capture_id uuid,
  source_kind text not null default 'seminar' check (source_kind in ('meeting', 'seminar', 'lecture', 'voice')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists study_items_group_idx on study_items (group_id, created_at desc);
create index if not exists study_items_author_idx on study_items (author_id, created_at desc);

-- Free accounts may write three quiz or card sets a month. Notes already come
-- from a capture, so sharing one does not spend a generation.
create table if not exists study_generations (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('quiz', 'cards')),
  source_capture_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists study_generations_user_idx
  on study_generations (user_id, created_at desc);

insert into schema_migrations (version)
values ('016_study_exchange')
on conflict (version) do nothing;

-- Pricing tiers. The free allowance becomes a lifetime 100 minutes, counted
-- from `free_allowance_started_at`. The default fills existing accounts at
-- rollout so nobody loses minutes they already had. New checkouts record which
-- paid tier they belong to; older checkouts stay on the legacy Pro key.
alter table users
  add column if not exists free_allowance_started_at timestamptz not null default now();

alter table billing_checkouts
  add column if not exists plan_key text not null default 'pro';

insert into schema_migrations (version)
values ('017_pricing_tiers')
on conflict (version) do nothing;

-- Pay as you go minutes. A one-time pack purchase adds seconds to a wallet that
-- never expires, so it is a ledger rather than a column. Reserving a capture
-- records which pool it draws from, and settling a wallet capture writes the
-- negative usage row in the same transaction as the capture.
create table if not exists minute_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  delta_seconds integer not null,
  kind text not null check (kind in ('grant', 'purchase', 'usage')),
  pack_key text,
  reference text,
  capture_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists minute_ledger_purchase_idx
  on minute_ledger (reference) where kind = 'purchase';
create unique index if not exists minute_ledger_grant_idx
  on minute_ledger (user_id) where kind = 'grant';
create unique index if not exists minute_ledger_usage_idx
  on minute_ledger (user_id, capture_id) where kind = 'usage';
create index if not exists minute_ledger_user_idx on minute_ledger (user_id, created_at);

alter table usage_reservations add column if not exists source text not null default 'plan'
  check (source in ('plan', 'wallet', 'org'));
alter table billing_checkouts add column if not exists pack_key text;

insert into schema_migrations (version)
values ('018_payg_minutes')
on conflict (version) do nothing;

-- Follow-up emails sent through a connected Gmail. One row per send doubles as
-- the daily rate limit ledger, so a borrowed session cannot turn Gmail into a
-- relay for someone else's mail.
create table if not exists integration_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  provider text not null default 'gmail' check (provider in ('gmail')),
  session_id uuid references captures(id) on delete set null,
  message_id text not null default '',
  recipients text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists integration_messages_user_idx on integration_messages (user_id, created_at desc);

insert into schema_migrations (version)
values ('019_gmail_followups')
on conflict (version) do nothing;

-- Yearly subscriptions, the Power Max tier and metered custom minute packs.
-- Paystack plans are keyed by billing cycle as well as tier, so the same tier
-- can hold a monthly and an annual plan without overwriting one with the
-- other. Checkouts remember which cycle they bought. Custom packs already fit
-- in the existing text pack_key columns, so no new ledger table is needed.
alter table billing_checkouts
  add column if not exists interval text not null default 'monthly';

do $$
begin
  if exists (
    select 1
      from pg_constraint
     where conrelid = 'billing_plans'::regclass
       and contype = 'p'
       and array_length(conkey, 1) = 2
  ) then
    alter table billing_plans drop constraint if exists billing_plans_pkey;
    alter table billing_plans add primary key (provider, plan_key, interval);
  end if;
end $$;

insert into schema_migrations (version)
values ('020_yearly_plans_metered')
on conflict (version) do nothing;
