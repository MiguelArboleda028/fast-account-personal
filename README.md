# Fast Account Personal OE

Sistema de contabilidad personal en espanol con soporte de cuentas multiples, deudas y movimientos integrales.

## Stack

- Next.js (App Router)
- Drizzle ORM + Supabase Postgres
- TanStack Query (mutaciones optimistas)
- Zod (validacion estricta)
- UI responsive para movil y PC

## Requisitos funcionales implementados

- Dashboard con saldo total, saldo total de deuda y saldo de ahorro.
- Registro de cuentas (efectivo, banco, ahorro) con saldo inicial.
- Registro de deudas desde el boton + del panel de deuda.
- Formulario de transacciones con tipos:
	- Gasto
	- Ingreso
	- Transferencia
	- Deuda (pago de deuda)
- Historial completo de movimientos con valor, fecha y contexto.
- Moneda ISO fija en COP.

## Flujo de integridad

- Todas las operaciones se ejecutan en transacciones SQL server-side.
- Una transferencia mueve saldos entre cuentas sin alterar el saldo total consolidado.
- Un gasto reduce cuenta y saldo total.
- Un ingreso aumenta cuenta y saldo total.
- Un pago de deuda reduce cuenta y deuda pendiente.
- Se bloquea gasto/transferencia/pago si no hay saldo suficiente.

## Archivos clave

- Modelo relacional Drizzle: db/schema.ts
- SQL exacto de estructura para Supabase: db/schema.sql
- Politicas RLS listas para Supabase SQL editor: db/rls.sql
- Cliente DB server-side: db/client.ts
- Logica de negocio transaccional: lib/server/finance-store.ts
- API routes:
	- app/api/state/route.ts
	- app/api/accounts/route.ts
	- app/api/debts/route.ts
	- app/api/movements/route.ts
- Frontend principal: components/finance-commander.tsx

## Variables de entorno

El archivo .env.local ya contiene las credenciales entregadas. Variables utilizadas:

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- DATABASE_URL
- SUPABASE_PUBLISHABLE_KEY
- SUPABASE_SECRET_KEY
- SUPABASE_USER_ID

Para pruebas automatizadas de usuario autenticado:

- SMOKE_USER_EMAIL
- SMOKE_USER_PASSWORD
- APP_BASE_URL (opcional, por defecto http://localhost:3001)

## Puesta en marcha

1. Instalar dependencias:

```bash
npm install
```

2. Generar migraciones Drizzle (opcional, recomendado):

```bash
npm run db:generate
```

3. Aplicar esquema a la base de datos (elige una opcion):

Opcion A (recomendada para SQL Editor en Supabase):

- Ejecuta primero db/schema.sql
- Ejecuta despues db/rls.sql

Opcion B (CLI Drizzle):

```bash
npm run db:push
```

4. Verificar que existen tablas antes de RLS:

```sql
select tablename
from pg_tables
where schemaname = 'public'
and tablename in ('profiles', 'accounts', 'debts', 'movements', 'movement_entries', 'debt_entries');
```

5. Levantar en local:

```bash
npm run dev
```

## Autenticación real

- La app ahora requiere iniciar sesión con usuario real de Supabase en el formulario inicial.
- Todas las rutas API exigen token bearer válido y devuelven 401 sin sesión.

## Prueba de usuario completa (smoke)

Con el servidor levantado en local y tus credenciales de usuario:

```bash
set SMOKE_USER_EMAIL=tu-correo@dominio.com
set SMOKE_USER_PASSWORD=tu_password
npm run qa:smoke-auth
```

Este flujo prueba como usuario real:

- lectura de dashboard
- creación de cuentas
- creación de deuda
- gasto
- ingreso
- transferencia
- pago de deuda
- validación de transferencia inválida

## Build de produccion

```bash
npm run build
```

Estado actual: build OK.

## Despliegue en Vercel

1. Importar el repositorio en Vercel.
2. Configurar las variables de entorno del proyecto con las mismas claves de .env.local.
3. Ejecutar el deploy.
4. Verificar que los endpoints API respondan:
	 - /api/state
	 - /api/accounts
	 - /api/debts
	 - /api/movements

## Nota sobre runtime

- La UI puede servirse globalmente desde Vercel sin problema.
- Las rutas API se mantienen en runtime Node.js para compatibilidad total con Drizzle + postgres.
