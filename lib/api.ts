import type { Account, Debt, FinanceState, Movement, TransactionType } from '@/lib/types';

type ApiErrorShape = {
  message?: string;
};

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as ApiErrorShape;
    throw new Error(payload.message ?? 'Error inesperado en la API');
  }

  return (await response.json()) as T;
}

function authHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
  };
}

export async function fetchFinanceState(accessToken: string) {
  const response = await fetch('/api/state', {
    method: 'GET',
    cache: 'no-store',
    headers: authHeaders(accessToken),
  });

  return parseResponse<FinanceState>(response);
}

export async function createAccountRequest(payload: {
  accessToken: string;
  name: string;
  kind: 'efectivo' | 'banco' | 'ahorro';
  openingBalance: number;
}) {
  const response = await fetch('/api/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(payload.accessToken) },
    body: JSON.stringify({
      name: payload.name,
      kind: payload.kind,
      openingBalance: payload.openingBalance,
    }),
  });

  return parseResponse<Account>(response);
}

export async function createDebtRequest(payload: { accessToken: string; amount: number; description: string }) {
  const response = await fetch('/api/debts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(payload.accessToken) },
    body: JSON.stringify({
      amount: payload.amount,
      description: payload.description,
    }),
  });

  return parseResponse<{ ok: true }>(response);
}

export async function createMovementRequest(payload: {
  accessToken: string;
  type: TransactionType;
  amount: number;
  description: string;
  sourceAccountId?: string;
  destinationAccountId?: string;
  debtId?: string;
}) {
  const response = await fetch('/api/movements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(payload.accessToken) },
    body: JSON.stringify({
      type: payload.type,
      amount: payload.amount,
      description: payload.description,
      sourceAccountId: payload.sourceAccountId,
      destinationAccountId: payload.destinationAccountId,
      debtId: payload.debtId,
    }),
  });

  return parseResponse<{ ok: true }>(response);
}

export function patchOptimisticState({
  state,
  movement,
}: {
  state: FinanceState;
  movement: Movement;
}): FinanceState {
  const nextState: FinanceState = {
    accounts: state.accounts.map((account) => ({ ...account })),
    debts: state.debts.map((debt) => ({ ...debt })),
    movements: [movement, ...state.movements],
  };

  const amount = movement.amount;

  if (movement.type === 'gasto' && movement.sourceAccountId) {
    const source = nextState.accounts.find((item) => item.id === movement.sourceAccountId);
    if (source) {
      source.balance = source.balance - amount;
    }
  }

  if (movement.type === 'ingreso' && movement.destinationAccountId) {
    const destination = nextState.accounts.find((item) => item.id === movement.destinationAccountId);
    if (destination) {
      destination.balance = destination.balance + amount;
    }
  }

  if (movement.type === 'transferencia' && movement.sourceAccountId && movement.destinationAccountId) {
    const source = nextState.accounts.find((item) => item.id === movement.sourceAccountId);
    const destination = nextState.accounts.find((item) => item.id === movement.destinationAccountId);

    if (source) {
      source.balance = source.balance - amount;
    }

    if (destination) {
      destination.balance = destination.balance + amount;
    }
  }

  if (movement.type === 'deuda' && movement.sourceAccountId && movement.debtId) {
    const source = nextState.accounts.find((item) => item.id === movement.sourceAccountId);
    const debt = nextState.debts.find((item) => item.id === movement.debtId);

    if (source) {
      source.balance = source.balance - amount;
    }

    if (debt) {
      debt.remainingAmount = debt.remainingAmount - amount;
      debt.status = debt.remainingAmount <= 0 ? 'closed' : debt.status;
    }
  }

  return nextState;
}
