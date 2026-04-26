import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const accountKindEnum = pgEnum('account_kind', ['cash', 'bank', 'savings']);
export const movementKindEnum = pgEnum('movement_kind', ['expense', 'income', 'transfer', 'debt_opening', 'debt_payment']);
export const movementDirectionEnum = pgEnum('movement_direction', ['in', 'out']);
export const debtStatusEnum = pgEnum('debt_status', ['open', 'closed']);

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: accountKindEnum('kind').notNull(),
    currency: text('currency').notNull().default('COP'),
    openingBalance: numeric('opening_balance', { precision: 18, scale: 2 }).notNull().default('0'),
    cachedBalance: numeric('cached_balance', { precision: 18, scale: 2 }).notNull().default('0'),
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userNameIdx: uniqueIndex('accounts_user_name_idx').on(table.userId, table.name),
    userKindIdx: index('accounts_user_kind_idx').on(table.userId, table.kind),
    balanceCheck: check('accounts_balance_check', sql`${table.cachedBalance} >= 0 and ${table.openingBalance} >= 0`),
  }),
);

export const debts = pgTable(
  'debts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    currency: text('currency').notNull().default('COP'),
    originalAmount: numeric('original_amount', { precision: 18, scale: 2 }).notNull(),
    remainingAmount: numeric('remaining_amount', { precision: 18, scale: 2 }).notNull(),
    interestRateBps: integer('interest_rate_bps').notNull().default(0),
    status: debtStatusEnum('status').notNull().default('open'),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => ({
    userTitleIdx: index('debts_user_title_idx').on(table.userId, table.title),
    userStatusIdx: index('debts_user_status_idx').on(table.userId, table.status),
    debtAmountCheck: check('debts_amount_check', sql`${table.originalAmount} > 0 and ${table.remainingAmount} >= 0`),
  }),
);

export const movements = pgTable(
  'movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kind: movementKindEnum('kind').notNull(),
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('COP'),
    description: text('description').notNull(),
    sourceAccountId: uuid('source_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    destinationAccountId: uuid('destination_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    debtId: uuid('debt_id').references(() => debts.id, { onDelete: 'set null' }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userMovementIdx: index('movements_user_created_idx').on(table.userId, table.createdAt),
    movementAmountCheck: check('movements_amount_check', sql`${table.amount} > 0`),
  }),
);

export const movementEntries = pgTable(
  'movement_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    movementId: uuid('movement_id')
      .notNull()
      .references(() => movements.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    direction: movementDirectionEnum('direction').notNull(),
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    movementAccountIdx: index('movement_entries_movement_account_idx').on(table.movementId, table.accountId),
    movementEntryCheck: check('movement_entries_amount_check', sql`${table.amount} > 0`),
  }),
);

export const debtEntries = pgTable(
  'debt_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    movementId: uuid('movement_id')
      .notNull()
      .references(() => movements.id, { onDelete: 'cascade' }),
    debtId: uuid('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    direction: movementDirectionEnum('direction').notNull(),
    amount: numeric('amount', { precision: 18, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    debtMovementIdx: index('debt_entries_movement_debt_idx').on(table.movementId, table.debtId),
    debtEntryCheck: check('debt_entries_amount_check', sql`${table.amount} > 0`),
  }),
);

export const rlsSql = [
  `alter table profiles enable row level security;`,
  `alter table accounts enable row level security;`,
  `alter table debts enable row level security;`,
  `alter table movements enable row level security;`,
  `alter table movement_entries enable row level security;`,
  `alter table debt_entries enable row level security;`,
  `create policy "profiles_select_own" on profiles for select using (id = auth.uid());`,
  `create policy "profiles_insert_own" on profiles for insert with check (id = auth.uid());`,
  `create policy "profiles_update_own" on profiles for update using (id = auth.uid()) with check (id = auth.uid());`,
  `create policy "accounts_select_own" on accounts for select using (user_id = auth.uid());`,
  `create policy "accounts_insert_own" on accounts for insert with check (user_id = auth.uid());`,
  `create policy "accounts_update_own" on accounts for update using (user_id = auth.uid()) with check (user_id = auth.uid());`,
  `create policy "debts_select_own" on debts for select using (user_id = auth.uid());`,
  `create policy "debts_insert_own" on debts for insert with check (user_id = auth.uid());`,
  `create policy "debts_update_own" on debts for update using (user_id = auth.uid()) with check (user_id = auth.uid());`,
  `create policy "movements_select_own" on movements for select using (user_id = auth.uid());`,
  `create policy "movements_insert_own" on movements for insert with check (user_id = auth.uid());`,
  `create policy "movement_entries_select_own" on movement_entries for select using (exists (select 1 from movements m where m.id = movement_entries.movement_id and m.user_id = auth.uid()));`,
  `create policy "movement_entries_insert_own" on movement_entries for insert with check (exists (select 1 from movements m where m.id = movement_entries.movement_id and m.user_id = auth.uid()));`,
  `create policy "debt_entries_select_own" on debt_entries for select using (exists (select 1 from movements m where m.id = debt_entries.movement_id and m.user_id = auth.uid()));`,
  `create policy "debt_entries_insert_own" on debt_entries for insert with check (exists (select 1 from movements m where m.id = debt_entries.movement_id and m.user_id = auth.uid()));`,
];
