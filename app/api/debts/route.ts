import { NextResponse } from 'next/server';
import { createDebt } from '@/lib/server/finance-store';
import { requireAuthenticatedUser } from '@/lib/supabase-server';
import { debtSchema } from '@/lib/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = debtSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ message: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    }

    await createDebt(user, parsed.data);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No fue posible crear la deuda';
    const status = message === 'No autenticado' || message === 'Sesión inválida' ? 401 : 500;
    return NextResponse.json({ message }, { status });
  }
}
