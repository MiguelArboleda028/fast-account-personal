import { NextResponse } from 'next/server';
import { getFinanceState } from '@/lib/server/finance-store';
import { requireAuthenticatedUser } from '@/lib/supabase-server';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const state = await getFinanceState(user);
    return NextResponse.json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No fue posible consultar el estado financiero';
    const status = message === 'No autenticado' || message === 'Sesión inválida' ? 401 : 500;
    return NextResponse.json({ message }, { status });
  }
}
