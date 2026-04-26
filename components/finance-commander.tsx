'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoney, roundMoney } from '@/lib/balances';
import { createAccountRequest, createDebtRequest, createMovementRequest, fetchFinanceState, patchOptimisticState } from '@/lib/api';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { accountSchema, debtSchema, transactionSchema } from '@/lib/validators';
import type { Account, AccountKind, Debt, FinanceState, Movement, MovementType, TransactionType } from '@/lib/types';

type AccountModalState = {
  name: string;
  kind: AccountKind;
  openingBalance: string;
};

type DebtModalState = {
  amount: string;
  description: string;
};

type TransactionFormState = {
  type: TransactionType;
  amount: string;
  description: string;
  sourceAccountId: string;
  destinationAccountId: string;
  debtId: string;
};

const initialTransactionForm: TransactionFormState = {
  type: 'gasto',
  amount: '',
  description: '',
  sourceAccountId: '',
  destinationAccountId: '',
  debtId: '',
};

const emptyState: FinanceState = {
  accounts: [],
  debts: [],
  movements: [],
};

const accountKindLabels: Record<AccountKind, string> = {
  efectivo: 'Efectivo',
  banco: 'Cuenta bancaria',
  ahorro: 'Ahorro',
};

const transactionLabels: Record<TransactionType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
  deuda: 'Deuda',
};

const badgeClassByType: Record<MovementType, string> = {
  ingreso: 'badge badge--income',
  gasto: 'badge badge--expense',
  transferencia: 'badge badge--transfer',
  deuda: 'badge badge--debt',
  apertura_deuda: 'badge badge--debt',
};

function nowIso() {
  return new Date().toISOString();
}

function createOptimisticId() {
  return `tmp-${crypto.randomUUID()}`;
}

function formatDate(isoDate: string) {
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(isoDate));
}

function getTransactionSummary({
  type,
  amount,
  sourceAccount,
  destinationAccount,
  debt,
}: {
  type: MovementType;
  amount: number;
  sourceAccount?: Account;
  destinationAccount?: Account;
  debt?: Debt;
}) {
  if (type === 'ingreso') {
    return `Entrada de ${formatMoney(amount)}${destinationAccount ? ` en ${destinationAccount.name}` : ''}`;
  }

  if (type === 'gasto') {
    return `Salida de ${formatMoney(amount)}${sourceAccount ? ` desde ${sourceAccount.name}` : ''}`;
  }

  if (type === 'transferencia') {
    return `${sourceAccount?.name ?? 'Cuenta origen'} -> ${destinationAccount?.name ?? 'Cuenta destino'}`;
  }

  if (type === 'deuda') {
    return `Pago de deuda${debt ? `: ${debt.title}` : ''}`;
  }

  return debt ? `Nueva deuda: ${debt.title}` : 'Apertura de deuda';
}

function badgeLabel(type: MovementType) {
  switch (type) {
    case 'ingreso':
      return 'Ingreso';
    case 'gasto':
      return 'Gasto';
    case 'transferencia':
      return 'Transferencia';
    case 'deuda':
      return 'Pago de deuda';
    case 'apertura_deuda':
      return 'Nueva deuda';
  }
}

export function FinanceCommander() {
  const queryClient = useQueryClient();
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [transactionForm, setTransactionForm] = useState<TransactionFormState>(initialTransactionForm);
  const [accountForm, setAccountForm] = useState<AccountModalState>({
    name: '',
    kind: 'efectivo',
    openingBalance: '',
  });
  const [debtForm, setDebtForm] = useState<DebtModalState>({
    amount: '',
    description: '',
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;

    supabaseBrowser.auth.getSession().then(({ data }) => {
      if (!mounted) {
        return;
      }

      setAccessToken(data.session?.access_token ?? null);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      setAccessToken(session?.access_token ?? null);
      queryClient.invalidateQueries({ queryKey: ['finance-state'] });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  const financeQuery = useQuery({
    queryKey: ['finance-state', accessToken],
    queryFn: () => fetchFinanceState(accessToken ?? ''),
    enabled: Boolean(accessToken),
  });

  const state = financeQuery.data ?? emptyState;
  const availableAccounts = state.accounts.filter((account) => !account.archived);
  const availableDebts = state.debts.filter((debt) => debt.status === 'open');

  const totalBalance = useMemo(() => roundMoney(availableAccounts.reduce((sum, account) => sum + account.balance, 0)), [availableAccounts]);
  const debtBalance = useMemo(() => roundMoney(availableDebts.reduce((sum, debt) => sum + debt.remainingAmount, 0)), [availableDebts]);
  const savingsBalance = useMemo(
    () => roundMoney(availableAccounts.filter((account) => account.kind === 'ahorro').reduce((sum, account) => sum + account.balance, 0)),
    [availableAccounts],
  );

  const addAccountMutation = useMutation({
    mutationFn: createAccountRequest,
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ['finance-state', accessToken] });
      const previous = queryClient.getQueryData<FinanceState>(['finance-state', accessToken]);

      if (previous) {
        queryClient.setQueryData<FinanceState>(['finance-state', accessToken], {
          ...previous,
          accounts: [
            {
              id: createOptimisticId(),
              name: payload.name,
              kind: payload.kind,
              balance: payload.openingBalance,
              createdAt: nowIso(),
              archived: false,
            },
            ...previous.accounts,
          ],
        });
      }

      return { previous };
    },
    onError: (error, _payload, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['finance-state', accessToken], context.previous);
      }
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'No fue posible crear la cuenta' });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Cuenta creada con éxito.' });
      setAccountForm({ name: '', kind: 'efectivo', openingBalance: '' });
      setAccountModalOpen(false);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['finance-state', accessToken] });
    },
  });

  const addDebtMutation = useMutation({
    mutationFn: createDebtRequest,
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ['finance-state', accessToken] });
      const previous = queryClient.getQueryData<FinanceState>(['finance-state', accessToken]);

      if (previous) {
        const amount = payload.amount;
        const debtId = createOptimisticId();
        queryClient.setQueryData<FinanceState>(['finance-state', accessToken], {
          ...previous,
          debts: [
            {
              id: debtId,
              title: payload.description,
              description: payload.description,
              originalAmount: amount,
              remainingAmount: amount,
              status: 'open',
              createdAt: nowIso(),
            },
            ...previous.debts,
          ],
          movements: [
            {
              id: createOptimisticId(),
              type: 'apertura_deuda',
              amount,
              description: payload.description,
              createdAt: nowIso(),
              debtId,
              summary: `Se registró una nueva deuda por ${formatMoney(amount)}`,
            },
            ...previous.movements,
          ],
        });
      }

      return { previous };
    },
    onError: (error, _payload, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['finance-state', accessToken], context.previous);
      }
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'No fue posible registrar la deuda' });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Deuda registrada correctamente.' });
      setDebtForm({ amount: '', description: '' });
      setDebtModalOpen(false);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['finance-state', accessToken] });
    },
  });

  const addMovementMutation = useMutation({
    mutationFn: createMovementRequest,
    onMutate: async (payload) => {
      await queryClient.cancelQueries({ queryKey: ['finance-state', accessToken] });
      const previous = queryClient.getQueryData<FinanceState>(['finance-state', accessToken]);

      if (previous) {
        const amount = payload.amount;
        const sourceAccount = payload.sourceAccountId ? previous.accounts.find((item) => item.id === payload.sourceAccountId) : undefined;
        const destinationAccount = payload.destinationAccountId ? previous.accounts.find((item) => item.id === payload.destinationAccountId) : undefined;
        const debt = payload.debtId ? previous.debts.find((item) => item.id === payload.debtId) : undefined;

        const optimisticMovement: Movement = {
          id: createOptimisticId(),
          type: payload.type,
          amount,
          description: payload.description,
          sourceAccountId: payload.sourceAccountId,
          destinationAccountId: payload.destinationAccountId,
          debtId: payload.debtId,
          createdAt: nowIso(),
          summary: getTransactionSummary({
            type: payload.type,
            amount,
            sourceAccount,
            destinationAccount,
            debt,
          }),
        };

        queryClient.setQueryData<FinanceState>(['finance-state', accessToken], patchOptimisticState({ state: previous, movement: optimisticMovement }));
      }

      return { previous };
    },
    onError: (error, _payload, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['finance-state', accessToken], context.previous);
      }
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'No fue posible guardar la transacción' });
    },
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Movimiento guardado.' });
      setTransactionForm(initialTransactionForm);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['finance-state', accessToken] });
    },
  });

  async function signInWithPassword() {
    setAuthSubmitting(true);

    const { error } = await supabaseBrowser.auth.signInWithPassword({
      email,
      password,
    });

    setAuthSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', message: error.message });
      return;
    }

    setFeedback({ type: 'success', message: 'Sesión iniciada correctamente.' });
    setPassword('');
  }

  async function signOut() {
    await supabaseBrowser.auth.signOut();
    setFeedback({ type: 'success', message: 'Sesión cerrada.' });
    queryClient.clear();
  }

  function closeFeedback() {
    setFeedback(null);
  }

  function handleAddAccount() {
    if (!accessToken) {
      setFeedback({ type: 'error', message: 'Debes iniciar sesión para crear cuentas.' });
      return;
    }

    const parsed = accountSchema.safeParse({
      name: accountForm.name,
      kind: accountForm.kind,
      openingBalance: accountForm.openingBalance,
    });

    if (!parsed.success) {
      setFeedback({ type: 'error', message: parsed.error.issues[0]?.message ?? 'Revisa los datos de la cuenta.' });
      return;
    }

    const duplicate = availableAccounts.some((account) => account.name.toLowerCase() === parsed.data.name.trim().toLowerCase());
    if (duplicate) {
      setFeedback({ type: 'error', message: 'Ya existe una cuenta con ese nombre.' });
      return;
    }

    addAccountMutation.mutate({
      accessToken,
      name: parsed.data.name.trim(),
      kind: parsed.data.kind,
      openingBalance: roundMoney(parsed.data.openingBalance),
    });
  }

  function handleAddDebt() {
    if (!accessToken) {
      setFeedback({ type: 'error', message: 'Debes iniciar sesión para registrar deudas.' });
      return;
    }

    const parsed = debtSchema.safeParse({
      amount: debtForm.amount,
      description: debtForm.description,
    });

    if (!parsed.success) {
      setFeedback({ type: 'error', message: parsed.error.issues[0]?.message ?? 'Revisa los datos de la deuda.' });
      return;
    }

    addDebtMutation.mutate({
      accessToken,
      amount: roundMoney(parsed.data.amount),
      description: parsed.data.description.trim(),
    });
  }

  function handleTransactionSubmit() {
    if (!accessToken) {
      setFeedback({ type: 'error', message: 'Debes iniciar sesión para guardar transacciones.' });
      return;
    }

    const parsed = transactionSchema.safeParse(transactionForm);

    if (!parsed.success) {
      setFeedback({ type: 'error', message: parsed.error.issues[0]?.message ?? 'Revisa el formulario de transacción.' });
      return;
    }

    const data = parsed.data;
    const amount = roundMoney(data.amount);
    const sourceAccount = data.sourceAccountId ? availableAccounts.find((account) => account.id === data.sourceAccountId) : undefined;
    const destinationAccount = data.destinationAccountId ? availableAccounts.find((account) => account.id === data.destinationAccountId) : undefined;
    const debt = data.debtId ? availableDebts.find((item) => item.id === data.debtId) : undefined;

    if (data.type === 'gasto' && !sourceAccount) {
      setFeedback({ type: 'error', message: 'Selecciona una cuenta de origen.' });
      return;
    }

    if (data.type === 'ingreso' && !destinationAccount) {
      setFeedback({ type: 'error', message: 'Selecciona una cuenta destino.' });
      return;
    }

    if (data.type === 'transferencia') {
      if (!sourceAccount || !destinationAccount) {
        setFeedback({ type: 'error', message: 'Selecciona las dos cuentas de la transferencia.' });
        return;
      }

      if (sourceAccount.id === destinationAccount.id) {
        setFeedback({ type: 'error', message: 'La transferencia debe ir entre cuentas diferentes.' });
        return;
      }
    }

    if (data.type === 'deuda' && (!sourceAccount || !debt)) {
      setFeedback({ type: 'error', message: 'Selecciona una cuenta origen y una deuda activa.' });
      return;
    }

    if (sourceAccount && sourceAccount.balance < amount && data.type !== 'ingreso') {
      setFeedback({ type: 'error', message: 'La cuenta de origen no tiene saldo suficiente.' });
      return;
    }

    if (debt && data.type === 'deuda' && debt.remainingAmount < amount) {
      setFeedback({ type: 'error', message: 'El monto no puede ser mayor que la deuda pendiente.' });
      return;
    }

    addMovementMutation.mutate({
      accessToken,
      type: data.type,
      amount,
      description: data.description.trim(),
      sourceAccountId: data.sourceAccountId || undefined,
      destinationAccountId: data.destinationAccountId || undefined,
      debtId: data.debtId || undefined,
    });
  }

  if (authLoading) {
    return <main className="app-shell"><div className="section-card">Cargando sesión...</div></main>;
  }

  if (!accessToken) {
    return (
      <main className="app-shell">
        <section className="section-card" style={{ maxWidth: 560, margin: '2rem auto' }}>
          <div className="section-card__header">
            <div>
              <h2>Iniciar sesión</h2>
              <p>Usa tu usuario real de Supabase para habilitar todas las operaciones.</p>
            </div>
          </div>
          {feedback ? <div className={`toast ${feedback.type === 'error' ? 'toast--error' : ''}`}>{feedback.message}</div> : null}
          <div className="form-grid">
            <label className="field">
              <span>Correo</span>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tu-correo@dominio.com" />
            </label>
            <label className="field">
              <span>Contraseña</span>
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••" />
            </label>
            <button type="button" className="button button--primary" onClick={signInWithPassword} disabled={authSubmitting}>
              Entrar
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (financeQuery.isLoading) {
    return <main className="app-shell"><div className="section-card">Cargando tus datos financieros...</div></main>;
  }

  if (financeQuery.isError) {
    return (
      <main className="app-shell">
        <div className="section-card">
          No fue posible cargar el estado financiero. Revisa tu sesión, conexión a Supabase y la variable DATABASE_URL.
        </div>
      </main>
    );
  }

  const accountRows = availableAccounts.length ? (
    <div className="two-column">
      {availableAccounts.map((account) => (
        <article key={account.id} className="account-card">
          <div className="account-card__top">
            <div>
              <p className="account-card__title">{account.name}</p>
              <p className="account-card__kind">{accountKindLabels[account.kind]}</p>
            </div>
            <span className="badge">COP</span>
          </div>
          <p className="account-card__balance">{formatMoney(account.balance)}</p>
        </article>
      ))}
    </div>
  ) : (
    <div className="empty-state">Todavía no tienes cuentas. Usa el botón + para crear Bancolombia, Nequi, Efectivo o una cuenta de ahorro.</div>
  );

  const debtRows = availableDebts.length ? (
    <div className="list">
      {availableDebts.map((debt) => (
        <article key={debt.id} className="list-item">
          <div className="list-item__top">
            <strong className="list-item__title">{debt.title}</strong>
            <span className="badge badge--debt">{debt.status === 'open' ? 'Activa' : 'Cerrada'}</span>
          </div>
          <div className="list-item__meta">
            <span>Pendiente</span>
            <strong>{formatMoney(debt.remainingAmount)}</strong>
          </div>
        </article>
      ))}
    </div>
  ) : (
    <div className="empty-state">No hay deudas registradas. El botón + del saldo de deuda te permite crear una nueva obligación.</div>
  );

  const isBusy = addAccountMutation.isPending || addDebtMutation.isPending || addMovementMutation.isPending;

  return (
    <main className="app-shell">
      <section className="hero">
        <span className="hero__eyebrow">Finance Commander Ultra</span>
        <h1>Control financiero personal claro, rápido y con deuda bajo control.</h1>
        <p>
          Lleva cuentas, ingresos, gastos, transferencias y pagos de deuda con una interfaz pensada para móvil y escritorio,
          en español y con lógica de saldos coherente.
        </p>
      </section>

      <div className="section-toolbar" style={{ marginBottom: 10 }}>
        <button type="button" className="button button--ghost" onClick={signOut}>Cerrar sesión</button>
      </div>

      {feedback ? (
        <div className={`toast ${feedback.type === 'error' ? 'toast--error' : ''}`} role="status" aria-live="polite">
          {feedback.message}
          <button type="button" className="button button--ghost" onClick={closeFeedback} style={{ marginLeft: 12, padding: '0.4rem 0.7rem' }}>
            Cerrar
          </button>
        </div>
      ) : null}

      <section className="grid kpi-grid" aria-label="Resumen financiero">
        <article className="kpi-card">
          <div className="kpi-card__top">
            <div>
              <p className="kpi-card__label">Saldo total</p>
              <p className="kpi-card__value">{formatMoney(totalBalance)}</p>
            </div>
          </div>
        </article>

        <article className="kpi-card kpi-card--debt">
          <div className="kpi-card__top">
            <div>
              <p className="kpi-card__label">Saldo total de deuda</p>
              <p className="kpi-card__value">{formatMoney(debtBalance)}</p>
            </div>
            <button type="button" className="icon-button" onClick={() => setDebtModalOpen(true)} aria-label="Agregar deuda">
              +
            </button>
          </div>
        </article>

        <article className="kpi-card kpi-card--savings">
          <div className="kpi-card__top">
            <div>
              <p className="kpi-card__label">Saldo de ahorro</p>
              <p className="kpi-card__value">{formatMoney(savingsBalance)}</p>
            </div>
          </div>
        </article>
      </section>

      <section className="grid transaction-grid" style={{ marginTop: '1rem' }}>
        <article className="section-card">
          <div className="section-card__header">
            <div>
              <h2>Transacción</h2>
              <p>Selecciona el tipo de movimiento y guarda el impacto exacto en tus cuentas.</p>
            </div>
          </div>

          <div className="pill-group" role="tablist" aria-label="Tipos de transacción">
            {Object.entries(transactionLabels).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`pill ${transactionForm.type === key ? 'pill--active' : ''}`}
                onClick={() =>
                  setTransactionForm((current) => ({
                    ...current,
                    type: key as TransactionType,
                    sourceAccountId: '',
                    destinationAccountId: '',
                    debtId: '',
                  }))
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="form-grid">
            <div className="form-row">
              <label className="field">
                <span>Valor</span>
                <input
                  inputMode="decimal"
                  placeholder="Ej. 25000"
                  value={transactionForm.amount}
                  onChange={(event) => setTransactionForm((current) => ({ ...current, amount: event.target.value }))}
                />
              </label>

              <label className="field">
                <span>Descripción</span>
                <input
                  placeholder="Ej. Cena, sueldo, transferencia"
                  value={transactionForm.description}
                  onChange={(event) => setTransactionForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
            </div>

            <div className="form-row">
              {transactionForm.type !== 'ingreso' ? (
                <label className="field">
                  <span>Cuenta origen</span>
                  <select
                    value={transactionForm.sourceAccountId}
                    onChange={(event) => setTransactionForm((current) => ({ ...current, sourceAccountId: event.target.value }))}
                    disabled={!availableAccounts.length}
                  >
                    <option value="">Selecciona una cuenta</option>
                    {availableAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} - {formatMoney(account.balance)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field">
                  <span>Cuenta destino</span>
                  <select
                    value={transactionForm.destinationAccountId}
                    onChange={(event) => setTransactionForm((current) => ({ ...current, destinationAccountId: event.target.value }))}
                    disabled={!availableAccounts.length}
                  >
                    <option value="">Selecciona una cuenta</option>
                    {availableAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} - {formatMoney(account.balance)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {transactionForm.type === 'transferencia' ? (
                <label className="field">
                  <span>Cuenta destino</span>
                  <select
                    value={transactionForm.destinationAccountId}
                    onChange={(event) => setTransactionForm((current) => ({ ...current, destinationAccountId: event.target.value }))}
                    disabled={!availableAccounts.length}
                  >
                    <option value="">Selecciona una cuenta</option>
                    {availableAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} - {formatMoney(account.balance)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {transactionForm.type === 'deuda' ? (
                <label className="field">
                  <span>Deuda</span>
                  <select
                    value={transactionForm.debtId}
                    onChange={(event) => setTransactionForm((current) => ({ ...current, debtId: event.target.value }))}
                    disabled={!availableDebts.length}
                  >
                    <option value="">Selecciona una deuda</option>
                    {availableDebts.map((debt) => (
                      <option key={debt.id} value={debt.id}>
                        {debt.title} - {formatMoney(debt.remainingAmount)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            <div className="section-toolbar">
              <button type="button" className="button button--primary" onClick={handleTransactionSubmit} disabled={isBusy}>
                Guardar transacción
              </button>
              <p className="helper">
                Gasto reduce el saldo de la cuenta y el total. Ingreso lo aumenta. Transferencia mueve dinero entre cuentas sin cambiar el total.
                Deuda reduce el saldo pendiente.
              </p>
            </div>
          </div>
        </article>

        <aside className="grid" style={{ gap: '1rem' }}>
          <article className="section-card">
            <div className="section-card__header">
              <div>
                <h2>Mis cuentas</h2>
                <p>Agrega cuentas bancarias, efectivo o ahorro con saldo inicial.</p>
              </div>
              <button type="button" className="icon-button" onClick={() => setAccountModalOpen(true)} aria-label="Agregar cuenta">
                +
              </button>
            </div>
            {accountRows}
          </article>

          <article className="section-card">
            <div className="section-card__header">
              <div>
                <h2>Deudas activas</h2>
                <p>Visualiza el saldo pendiente de cada obligación.</p>
              </div>
            </div>
            {debtRows}
          </article>
        </aside>
      </section>

      <section className="section-card" style={{ marginTop: '1rem' }}>
        <div className="section-card__header">
          <div>
            <h2>Movimientos</h2>
            <p>Historial completo de todo lo que entra, sale, se transfiere o se usa para deuda.</p>
          </div>
        </div>

        {state.movements.length ? (
          <div className="list">
            {state.movements.map((movement) => (
              <article key={movement.id} className="list-item">
                <div className="list-item__top">
                  <strong className="list-item__title">{movement.summary}</strong>
                  <span className={badgeClassByType[movement.type]}>{badgeLabel(movement.type)}</span>
                </div>
                <div className="list-item__meta">
                  <span>{formatDate(movement.createdAt)}</span>
                  <strong>{formatMoney(movement.amount)}</strong>
                </div>
                {movement.description ? <div className="helper">{movement.description}</div> : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state">Aún no hay movimientos. Cuando guardes la primera transacción aparecerá aquí con fecha, valor y origen/destino.</div>
        )}
      </section>

      {accountModalOpen ? (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Nueva cuenta">
          <button type="button" className="modal__backdrop" aria-label="Cerrar" onClick={() => setAccountModalOpen(false)} />
          <div className="modal__panel">
            <div className="modal__header">
              <div>
                <h3>Nueva cuenta</h3>
                <p>Registra una cuenta bancaria, efectivo o ahorro.</p>
              </div>
              <button type="button" className="button button--ghost" onClick={() => setAccountModalOpen(false)}>
                Cerrar
              </button>
            </div>
            <div className="modal__body">
              <label className="field">
                <span>Nombre</span>
                <input
                  placeholder="Ej. Nequi, Bancolombia, Efectivo"
                  value={accountForm.name}
                  onChange={(event) => setAccountForm((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
              <div className="form-row">
                <label className="field">
                  <span>Tipo de cuenta</span>
                  <select value={accountForm.kind} onChange={(event) => setAccountForm((current) => ({ ...current, kind: event.target.value as AccountKind }))}>
                    <option value="efectivo">Efectivo</option>
                    <option value="banco">Cuenta bancaria</option>
                    <option value="ahorro">Ahorro</option>
                  </select>
                </label>
                <label className="field">
                  <span>Saldo inicial</span>
                  <input
                    inputMode="decimal"
                    placeholder="Ej. 150000"
                    value={accountForm.openingBalance}
                    onChange={(event) => setAccountForm((current) => ({ ...current, openingBalance: event.target.value }))}
                  />
                </label>
              </div>
              <button type="button" className="button button--primary" onClick={handleAddAccount} disabled={isBusy}>
                Guardar cuenta
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {debtModalOpen ? (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Nueva deuda">
          <button type="button" className="modal__backdrop" aria-label="Cerrar" onClick={() => setDebtModalOpen(false)} />
          <div className="modal__panel">
            <div className="modal__header">
              <div>
                <h3>Agregar deuda</h3>
                <p>El monto se suma al cuadro de saldo total de deuda.</p>
              </div>
              <button type="button" className="button button--ghost" onClick={() => setDebtModalOpen(false)}>
                Cerrar
              </button>
            </div>
            <div className="modal__body">
              <label className="field">
                <span>Monto</span>
                <input
                  inputMode="decimal"
                  placeholder="Ej. 320000"
                  value={debtForm.amount}
                  onChange={(event) => setDebtForm((current) => ({ ...current, amount: event.target.value }))}
                />
              </label>
              <label className="field">
                <span>Descripción</span>
                <textarea
                  placeholder="Ej. Tarjeta, préstamo, cuota pendiente"
                  value={debtForm.description}
                  onChange={(event) => setDebtForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <button type="button" className="button button--primary" onClick={handleAddDebt} disabled={isBusy}>
                Guardar deuda
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
