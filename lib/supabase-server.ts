import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;

if (!url || !secret) {
  throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY');
}

export const supabaseServer = createClient(url, secret, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

export type AuthenticatedUser = {
  id: string;
  email: string;
};

export async function requireAuthenticatedUser(request: Request): Promise<AuthenticatedUser> {
  const authHeader = request.headers.get('authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    throw new Error('No autenticado');
  }

  const { data, error } = await supabaseServer.auth.getUser(token);

  if (error || !data.user) {
    throw new Error('Sesión inválida');
  }

  if (!data.user.email) {
    throw new Error('Usuario sin correo válido');
  }

  return {
    id: data.user.id,
    email: data.user.email,
  };
}
