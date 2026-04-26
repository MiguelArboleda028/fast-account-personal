export type AccountKind = 'efectivo' | 'banco' | 'ahorro';
export type TransactionType = 'gasto' | 'ingreso' | 'transferencia' | 'deuda';
export type MovementType = TransactionType | 'apertura_deuda';
export type DebtStatus = 'open' | 'closed';

export type Account = {
  id: string;
  name: string;
  kind: AccountKind;
  balance: number;
  createdAt: string;
  archived: boolean;
};

export type Debt = {
  id: string;
  title: string;
  description: string;
  originalAmount: number;
  remainingAmount: number;
  status: DebtStatus;
  createdAt: string;
};

export type Movement = {
  id: string;
  type: MovementType;
  amount: number;
  description: string;
  createdAt: string;
  sourceAccountId?: string;
  destinationAccountId?: string;
  debtId?: string;
  summary: string;
};

export type FinanceState = {
  accounts: Account[];
  debts: Debt[];
  movements: Movement[];
};
