create extension if not exists "pgcrypto";

do $$
begin
  if not exists (select 1 from pg_type where typname = 'account_kind') then
    create type account_kind as enum ('cash', 'bank', 'savings');
  end if;

  if not exists (select 1 from pg_type where typname = 'movement_kind') then
    create type movement_kind as enum ('expense', 'income', 'transfer', 'debt_opening', 'debt_payment');
  end if;
 
  if not exists (select 1 from pg_type where typname = 'movement_direction') then
    create type movement_direction as enum ('in', 'out');
  end if;

  if not exists (select 1 from pg_type where typname = 'debt_status') then
    create type debt_status as enum ('open', 'closed');
  end if;
end
$$;

create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  name text not null,
  kind account_kind not null,
  currency text not null default 'COP',
  opening_balance numeric(18,2) not null default 0,
  cached_balance numeric(18,2) not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_balance_check check (cached_balance >= 0 and opening_balance >= 0)
);

create table if not exists debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  currency text not null default 'COP',
  original_amount numeric(18,2) not null,
  remaining_amount numeric(18,2) not null,
  interest_rate_bps integer not null default 0,
  status debt_status not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint debts_amount_check check (original_amount > 0 and remaining_amount >= 0)
);

create table if not exists movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  kind movement_kind not null,
  amount numeric(18,2) not null,
  currency text not null default 'COP',
  description text not null,
  source_account_id uuid references accounts (id) on delete set null,
  destination_account_id uuid references accounts (id) on delete set null,
  debt_id uuid references debts (id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint movements_amount_check check (amount > 0)
);

create table if not exists movement_entries (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references movements (id) on delete cascade,
  account_id uuid not null references accounts (id) on delete cascade,
  direction movement_direction not null,
  amount numeric(18,2) not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint movement_entries_amount_check check (amount > 0)
);

create table if not exists debt_entries (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null references movements (id) on delete cascade,
  debt_id uuid not null references debts (id) on delete cascade,
  direction movement_direction not null,
  amount numeric(18,2) not null,
  created_at timestamptz not null default now(),
  constraint debt_entries_amount_check check (amount > 0)
);

create unique index if not exists accounts_user_name_idx on accounts (user_id, name);
create index if not exists accounts_user_kind_idx on accounts (user_id, kind);
drop index if exists debts_user_title_idx;
create index if not exists debts_user_title_idx on debts (user_id, title);
create index if not exists debts_user_status_idx on debts (user_id, status);
create index if not exists movements_user_created_idx on movements (user_id, created_at);
create index if not exists movement_entries_movement_account_idx on movement_entries (movement_id, account_id);
create index if not exists debt_entries_movement_debt_idx on debt_entries (movement_id, debt_id);
