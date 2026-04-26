alter table profiles enable row level security;
alter table accounts enable row level security;
alter table debts enable row level security;
alter table movements enable row level security;
alter table movement_entries enable row level security;
alter table debt_entries enable row level security;

drop policy if exists "profiles_select_own" on profiles;
drop policy if exists "profiles_insert_own" on profiles;
drop policy if exists "profiles_update_own" on profiles;
drop policy if exists "accounts_select_own" on accounts;
drop policy if exists "accounts_insert_own" on accounts;
drop policy if exists "accounts_update_own" on accounts;
drop policy if exists "debts_select_own" on debts;
drop policy if exists "debts_insert_own" on debts;
drop policy if exists "debts_update_own" on debts;
drop policy if exists "movements_select_own" on movements;
drop policy if exists "movements_insert_own" on movements;
drop policy if exists "movement_entries_select_own" on movement_entries;
drop policy if exists "movement_entries_insert_own" on movement_entries;
drop policy if exists "debt_entries_select_own" on debt_entries;
drop policy if exists "debt_entries_insert_own" on debt_entries;

create policy "profiles_select_own" on profiles for select using (id = auth.uid());
create policy "profiles_insert_own" on profiles for insert with check (id = auth.uid());
create policy "profiles_update_own" on profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "accounts_select_own" on accounts for select using (user_id = auth.uid());
create policy "accounts_insert_own" on accounts for insert with check (user_id = auth.uid());
create policy "accounts_update_own" on accounts for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "debts_select_own" on debts for select using (user_id = auth.uid());
create policy "debts_insert_own" on debts for insert with check (user_id = auth.uid());
create policy "debts_update_own" on debts for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "movements_select_own" on movements for select using (user_id = auth.uid());
create policy "movements_insert_own" on movements for insert with check (user_id = auth.uid());

create policy "movement_entries_select_own"
on movement_entries for select
using (
  exists (
    select 1 from movements m
    where m.id = movement_entries.movement_id and m.user_id = auth.uid()
  )
);

create policy "movement_entries_insert_own"
on movement_entries for insert
with check (
  exists (
    select 1 from movements m
    where m.id = movement_entries.movement_id and m.user_id = auth.uid()
  )
);

create policy "debt_entries_select_own"
on debt_entries for select
using (
  exists (
    select 1 from movements m
    where m.id = debt_entries.movement_id and m.user_id = auth.uid()
  )
);

create policy "debt_entries_insert_own"
on debt_entries for insert
with check (
  exists (
    select 1 from movements m
    where m.id = debt_entries.movement_id and m.user_id = auth.uid()
  )
);
