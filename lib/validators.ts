import { z } from 'zod';

const positiveMoneySchema = z.coerce.number().finite().positive().max(999999999999.99);
const nonNegativeMoneySchema = z.coerce.number().finite().nonnegative().max(999999999999.99);
const optionalUuidSchema = z.preprocess((value) => (value === '' ? undefined : value), z.string().uuid().optional());

export const accountKindValues = ['efectivo', 'banco', 'ahorro'] as const;
export const transactionTypeValues = ['gasto', 'ingreso', 'transferencia', 'deuda'] as const;

export const accountSchema = z.object({
  name: z.string().trim().min(2, 'El nombre de la cuenta es obligatorio').max(60, 'El nombre de la cuenta es muy largo'),
  kind: z.enum(accountKindValues),
  openingBalance: nonNegativeMoneySchema.default(0),
});

export const debtSchema = z.object({
  amount: positiveMoneySchema,
  description: z.string().trim().min(2, 'La descripción es obligatoria').max(120, 'La descripción es muy larga'),
});

export const transactionSchema = z.object({
  type: z.enum(transactionTypeValues),
  amount: positiveMoneySchema,
  description: z.string().trim().min(2, 'La descripción es obligatoria').max(120, 'La descripción es muy larga'),
  sourceAccountId: optionalUuidSchema,
  destinationAccountId: optionalUuidSchema,
  debtId: optionalUuidSchema,
});

export type AccountInput = z.infer<typeof accountSchema>;
export type DebtInput = z.infer<typeof debtSchema>;
export type TransactionInput = z.infer<typeof transactionSchema>;
