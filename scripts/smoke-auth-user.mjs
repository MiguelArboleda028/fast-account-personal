import { createClient } from '@supabase/supabase-js';

const baseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3001';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const userEmail = process.env.SMOKE_USER_EMAIL;
const userPassword = process.env.SMOKE_USER_PASSWORD;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY');
}

if (!userEmail || !userPassword) {
  throw new Error('Faltan SMOKE_USER_EMAIL y SMOKE_USER_PASSWORD para pruebas autenticadas');
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function logStep(name, ok, detail) {
  const prefix = ok ? 'OK' : 'FAIL';
  console.log(`[${prefix}] ${name}${detail ? ` -> ${detail}` : ''}`);
}

async function callApi(path, method, token, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

async function main() {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: userEmail,
    password: userPassword,
  });

  if (error || !data.session?.access_token) {
    throw new Error(`No se pudo iniciar sesión: ${error?.message ?? 'sin token'}`);
  }

  const token = data.session.access_token;
  logStep('login', true, userEmail);

  const state1 = await callApi('/api/state', 'GET', token);
  logStep('GET /api/state', state1.response.ok, `status=${state1.response.status}`);

  const accountNameA = `QA-A-${Date.now()}`;
  const accountNameB = `QA-B-${Date.now()}`;

  const accountA = await callApi('/api/accounts', 'POST', token, {
    name: accountNameA,
    kind: 'banco',
    openingBalance: 50000,
  });
  logStep('POST /api/accounts A', accountA.response.ok, `status=${accountA.response.status}`);

  const accountB = await callApi('/api/accounts', 'POST', token, {
    name: accountNameB,
    kind: 'ahorro',
    openingBalance: 20000,
  });
  logStep('POST /api/accounts B', accountB.response.ok, `status=${accountB.response.status}`);

  const debt = await callApi('/api/debts', 'POST', token, {
    amount: 30000,
    description: `QA-DEUDA-${Date.now()}`,
  });
  logStep('POST /api/debts', debt.response.ok, `status=${debt.response.status}`);

  const state2 = await callApi('/api/state', 'GET', token);
  const accounts = state2.payload.accounts ?? [];
  const debts = (state2.payload.debts ?? []).filter((item) => item.status === 'open');
  const source = accounts.find((item) => item.name === accountNameA);
  const destination = accounts.find((item) => item.name === accountNameB);
  const openDebt = debts[0];

  if (!source || !destination) {
    throw new Error('No se encontraron las cuentas de prueba en el estado');
  }

  const expense = await callApi('/api/movements', 'POST', token, {
    type: 'gasto',
    amount: 1000,
    description: 'QA-GASTO',
    sourceAccountId: source.id,
  });
  logStep('POST /api/movements gasto', expense.response.ok, `status=${expense.response.status}`);

  const income = await callApi('/api/movements', 'POST', token, {
    type: 'ingreso',
    amount: 1500,
    description: 'QA-INGRESO',
    destinationAccountId: destination.id,
  });
  logStep('POST /api/movements ingreso', income.response.ok, `status=${income.response.status}`);

  const transfer = await callApi('/api/movements', 'POST', token, {
    type: 'transferencia',
    amount: 700,
    description: 'QA-TRANSFERENCIA',
    sourceAccountId: source.id,
    destinationAccountId: destination.id,
  });
  logStep('POST /api/movements transferencia', transfer.response.ok, `status=${transfer.response.status}`);

  if (openDebt) {
    const debtPayment = await callApi('/api/movements', 'POST', token, {
      type: 'deuda',
      amount: 500,
      description: 'QA-PAGO-DEUDA',
      sourceAccountId: destination.id,
      debtId: openDebt.id,
    });
    logStep('POST /api/movements deuda', debtPayment.response.ok, `status=${debtPayment.response.status}`);
  } else {
    logStep('POST /api/movements deuda', false, 'sin deuda abierta para probar');
  }

  const invalidTransfer = await callApi('/api/movements', 'POST', token, {
    type: 'transferencia',
    amount: 10,
    description: 'QA-INVALID-TRANSFER',
    sourceAccountId: source.id,
    destinationAccountId: source.id,
  });

  logStep('transferencia inválida (misma cuenta)', !invalidTransfer.response.ok, `status=${invalidTransfer.response.status}`);

  const finalState = await callApi('/api/state', 'GET', token);
  logStep('GET /api/state final', finalState.response.ok, `movimientos=${(finalState.payload.movements ?? []).length}`);

  const hasAllKinds = ['gasto', 'ingreso', 'transferencia'].every((kind) =>
    (finalState.payload.movements ?? []).some((movement) => movement.type === kind),
  );

  logStep('validación tipos de movimientos visibles', hasAllKinds, hasAllKinds ? 'ok' : 'faltan tipos');

  await supabase.auth.signOut();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
