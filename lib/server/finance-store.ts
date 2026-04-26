import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { accounts, debtEntries, debts, movementEntries, movements, profiles } from '@/db/schema';
import { roundMoney } from '@/lib/balances';
import type { Account, AccountKind, Debt, FinanceState, Movement, MovementType, TransactionType } from '@/lib/types';

type MovementKindDb = 'expense' | 'income' | 'transfer' | 'debt_opening' | 'debt_payment';
type AccountKindDb = 'cash' | 'bank' | 'savings';

type CreateAccountInput = {
  name: string;
  kind: AccountKind;
  openingBalance: number;
};

type CreateDebtInput = {
  amount: number;
  description: string;
};

type CreateTransactionInput = {
  type: TransactionType;
  amount: number;
  description: string;
  sourceAccountId?: string;
  destinationAccountId?: string;
  debtId?: string;
};

function mapAccountKindToDb(kind: AccountKind): AccountKindDb {
  if (kind === 'efectivo') {
    return 'cash';
  }

  if (kind === 'ahorro') {
    return 'savings';
  }

  return 'bank';
}

function mapAccountKindFromDb(kind: AccountKindDb): AccountKind {
  if (kind === 'cash') {
    return 'efectivo';
  }

  if (kind === 'savings') {
    return 'ahorro';
  }

  return 'banco';
}

function mapMovementKindToDb(type: MovementType): MovementKindDb {
  if (type === 'gasto') {
    return 'expense';
  }

  if (type === 'ingreso') {
    return 'income';
  }

  if (type === 'transferencia') {
    return 'transfer';
  }

  if (type === 'deuda') {
    return 'debt_payment';
  }

  return 'debt_opening';
}

function mapMovementKindFromDb(kind: MovementKindDb): MovementType {
  if (kind === 'expense') {
    return 'gasto';
  }

  if (kind === 'income') {
    return 'ingreso';
  }

  if (kind === 'transfer') {
    return 'transferencia';
  }

  if (kind === 'debt_payment') {
    return 'deuda';
  }

  return 'apertura_deuda';
}

function parseMoney(value: string | number) {
  if (typeof value === 'number') {
    return roundMoney(value);
  }

  return roundMoney(Number(value));
}

async function ensureProfileExists(user: { id: string; email: string }) {
  const profile = await db.select().from(profiles).where(eq(profiles.id, user.id)).limit(1);
  if (profile.length) {
    return;
  }

  await db.insert(profiles).values({
    id: user.id,
    email: user.email,
    displayName: user.email,
  });
}

function buildSummary({
  type,
  amount,
  sourceAccount,
  destinationAccount,
  debt,
}: {
  type: MovementType;
  amount: number;
  sourceAccount?: { name: string };
  destinationAccount?: { name: string };
  debt?: { title: string };
}) {
  if (type === 'ingreso') {
    return `Entrada de ${amount.toLocaleString('es-CO')} COP${destinationAccount ? ` en ${destinationAccount.name}` : ''}`;
  }

  if (type === 'gasto') {
    return `Salida de ${amount.toLocaleString('es-CO')} COP${sourceAccount ? ` desde ${sourceAccount.name}` : ''}`;
  }

  if (type === 'transferencia') {
    return `${sourceAccount?.name ?? 'Cuenta origen'} -> ${destinationAccount?.name ?? 'Cuenta destino'}`;
  }

  if (type === 'deuda') {
    return `Pago de deuda${debt ? `: ${debt.title}` : ''}`;
  }

  return debt ? `Nueva deuda: ${debt.title}` : 'Apertura de deuda';
}

function toAccount(row: typeof accounts.$inferSelect): Account {
  return {
    id: row.id,
    name: row.name,
    kind: mapAccountKindFromDb(row.kind),
    balance: parseMoney(row.cachedBalance),
    createdAt: row.createdAt.toISOString(),
    archived: row.archived,
  };
}

function toDebt(row: typeof debts.$inferSelect): Debt {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    originalAmount: parseMoney(row.originalAmount),
    remainingAmount: parseMoney(row.remainingAmount),
    status: row.status,
    createdAt: row.openedAt.toISOString(),
  };
}

function toMovement(
  row: typeof movements.$inferSelect,
  sourceAccount?: { name: string },
  destinationAccount?: { name: string },
  debt?: { title: string },
): Movement {
  const type = mapMovementKindFromDb(row.kind);
  const amount = parseMoney(row.amount);

  return {
    id: row.id,
    type,
    amount,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    sourceAccountId: row.sourceAccountId ?? undefined,
    destinationAccountId: row.destinationAccountId ?? undefined,
    debtId: row.debtId ?? undefined,
    summary: buildSummary({
      type,
      amount,
      sourceAccount,
      destinationAccount,
      debt,
    }),
  };
}

export async function getFinanceState(user: { id: string; email: string }): Promise<FinanceState> {
  await ensureProfileExists(user);

  const [accountRows, debtRows, movementRows] = await Promise.all([
    db.select().from(accounts).where(and(eq(accounts.userId, user.id), eq(accounts.archived, false))),
    db.select().from(debts).where(eq(debts.userId, user.id)),
    db.select().from(movements).where(eq(movements.userId, user.id)).orderBy(desc(movements.createdAt)),
  ]);

  const accountMap = new Map(accountRows.map((row) => [row.id, row]));
  const debtMap = new Map(debtRows.map((row) => [row.id, row]));

  return {
    accounts: accountRows.map(toAccount),
    debts: debtRows.map(toDebt),
    movements: movementRows.map((row) =>
      toMovement(row, row.sourceAccountId ? accountMap.get(row.sourceAccountId) : undefined, row.destinationAccountId ? accountMap.get(row.destinationAccountId) : undefined, row.debtId ? debtMap.get(row.debtId) : undefined),
    ),
  };
}

export async function createAccount(user: { id: string; email: string }, input: CreateAccountInput) {
  await ensureProfileExists(user);

  const [created] = await db
    .insert(accounts)
    .values({
      userId: user.id,
      name: input.name.trim(),
      kind: mapAccountKindToDb(input.kind),
      openingBalance: String(roundMoney(input.openingBalance)),
      cachedBalance: String(roundMoney(input.openingBalance)),
      currency: 'COP',
    })
    .returning();

  return toAccount(created);
}

export async function createDebt(user: { id: string; email: string }, input: CreateDebtInput) {
  await ensureProfileExists(user);

  const amount = roundMoney(input.amount);

  await db.transaction(async (tx) => {
    const [createdDebt] = await tx
      .insert(debts)
      .values({
        userId: user.id,
        title: input.description.trim(),
        description: input.description.trim(),
        currency: 'COP',
        originalAmount: String(amount),
        remainingAmount: String(amount),
      })
      .returning();

    const [movement] = await tx
      .insert(movements)
      .values({
        userId: user.id,
        kind: mapMovementKindToDb('apertura_deuda'),
        amount: String(amount),
        currency: 'COP',
        description: input.description.trim(),
        debtId: createdDebt.id,
      })
      .returning();

    await tx.insert(debtEntries).values({
      movementId: movement.id,
      debtId: createdDebt.id,
      direction: 'in',
      amount: String(amount),
    });
  });
}

export async function createTransaction(user: { id: string; email: string }, input: CreateTransactionInput) {
  await ensureProfileExists(user);

  const amount = roundMoney(input.amount);

  await db.transaction(async (tx) => {
    if (input.type === 'gasto') {
      if (!input.sourceAccountId) {
        throw new Error('Cuenta origen requerida');
      }

      const [source] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, input.sourceAccountId), eq(accounts.userId, user.id)))
        .limit(1);

      if (!source) {
        throw new Error('Cuenta origen no encontrada');
      }

      const currentBalance = parseMoney(source.cachedBalance);
      if (currentBalance < amount) {
        throw new Error('Saldo insuficiente en cuenta origen');
      }

      await tx
        .update(accounts)
        .set({ cachedBalance: String(roundMoney(currentBalance - amount)), updatedAt: new Date() })
        .where(eq(accounts.id, source.id));

      const [movement] = await tx
        .insert(movements)
        .values({
          userId: user.id,
          kind: mapMovementKindToDb('gasto'),
          amount: String(amount),
          currency: 'COP',
          description: input.description.trim(),
          sourceAccountId: source.id,
        })
        .returning();

      await tx.insert(movementEntries).values({
        movementId: movement.id,
        accountId: source.id,
        direction: 'out',
        amount: String(amount),
      });

      return;
    }

    if (input.type === 'ingreso') {
      if (!input.destinationAccountId) {
        throw new Error('Cuenta destino requerida');
      }

      const [destination] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, input.destinationAccountId), eq(accounts.userId, user.id)))
        .limit(1);

      if (!destination) {
        throw new Error('Cuenta destino no encontrada');
      }

      const currentBalance = parseMoney(destination.cachedBalance);
      await tx
        .update(accounts)
        .set({ cachedBalance: String(roundMoney(currentBalance + amount)), updatedAt: new Date() })
        .where(eq(accounts.id, destination.id));

      const [movement] = await tx
        .insert(movements)
        .values({
          userId: user.id,
          kind: mapMovementKindToDb('ingreso'),
          amount: String(amount),
          currency: 'COP',
          description: input.description.trim(),
          destinationAccountId: destination.id,
        })
        .returning();

      await tx.insert(movementEntries).values({
        movementId: movement.id,
        accountId: destination.id,
        direction: 'in',
        amount: String(amount),
      });

      return;
    }

    if (input.type === 'transferencia') {
      if (!input.sourceAccountId || !input.destinationAccountId) {
        throw new Error('Cuentas de transferencia requeridas');
      }

      if (input.sourceAccountId === input.destinationAccountId) {
        throw new Error('La transferencia requiere cuentas diferentes');
      }

      const selectedAccounts = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.userId, user.id)));

      const source = selectedAccounts.find((item) => item.id === input.sourceAccountId);
      const destination = selectedAccounts.find((item) => item.id === input.destinationAccountId);

      if (!source || !destination) {
        throw new Error('Cuentas de transferencia no encontradas');
      }

      const sourceBalance = parseMoney(source.cachedBalance);
      const destinationBalance = parseMoney(destination.cachedBalance);

      if (sourceBalance < amount) {
        throw new Error('Saldo insuficiente en cuenta origen');
      }

      await tx
        .update(accounts)
        .set({ cachedBalance: String(roundMoney(sourceBalance - amount)), updatedAt: new Date() })
        .where(eq(accounts.id, source.id));

      await tx
        .update(accounts)
        .set({ cachedBalance: String(roundMoney(destinationBalance + amount)), updatedAt: new Date() })
        .where(eq(accounts.id, destination.id));

      const [movement] = await tx
        .insert(movements)
        .values({
          userId: user.id,
          kind: mapMovementKindToDb('transferencia'),
          amount: String(amount),
          currency: 'COP',
          description: input.description.trim(),
          sourceAccountId: source.id,
          destinationAccountId: destination.id,
        })
        .returning();

      await tx.insert(movementEntries).values([
        {
          movementId: movement.id,
          accountId: source.id,
          direction: 'out',
          amount: String(amount),
        },
        {
          movementId: movement.id,
          accountId: destination.id,
          direction: 'in',
          amount: String(amount),
        },
      ]);

      return;
    }

    if (input.type === 'deuda') {
      if (!input.sourceAccountId || !input.debtId) {
        throw new Error('Cuenta origen y deuda requeridas');
      }

      const [source] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, input.sourceAccountId), eq(accounts.userId, user.id)))
        .limit(1);

      const [debt] = await tx
        .select()
        .from(debts)
        .where(and(eq(debts.id, input.debtId), eq(debts.userId, user.id)))
        .limit(1);

      if (!source || !debt) {
        throw new Error('Cuenta o deuda no encontrada');
      }

      const sourceBalance = parseMoney(source.cachedBalance);
      const remainingDebt = parseMoney(debt.remainingAmount);

      if (sourceBalance < amount) {
        throw new Error('Saldo insuficiente en cuenta origen');
      }

      if (remainingDebt < amount) {
        throw new Error('El pago supera la deuda pendiente');
      }

      const newDebtBalance = roundMoney(remainingDebt - amount);

      await tx
        .update(accounts)
        .set({ cachedBalance: String(roundMoney(sourceBalance - amount)), updatedAt: new Date() })
        .where(eq(accounts.id, source.id));

      await tx
        .update(debts)
        .set({ remainingAmount: String(newDebtBalance), status: newDebtBalance === 0 ? 'closed' : 'open', closedAt: newDebtBalance === 0 ? new Date() : null })
        .where(eq(debts.id, debt.id));

      const [movement] = await tx
        .insert(movements)
        .values({
          userId: user.id,
          kind: mapMovementKindToDb('deuda'),
          amount: String(amount),
          currency: 'COP',
          description: input.description.trim(),
          sourceAccountId: source.id,
          debtId: debt.id,
        })
        .returning();

      await tx.insert(movementEntries).values({
        movementId: movement.id,
        accountId: source.id,
        direction: 'out',
        amount: String(amount),
      });

      await tx.insert(debtEntries).values({
        movementId: movement.id,
        debtId: debt.id,
        direction: 'out',
        amount: String(amount),
      });
    }
  });
}
