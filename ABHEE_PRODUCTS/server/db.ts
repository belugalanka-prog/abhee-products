import pg from 'pg';

/**
 * Postgres access. On Vercel use Supabase's "Transaction pooler" connection string
 * (port 6543) so short-lived serverless functions don't exhaust database connections.
 */

// Return numeric money columns and bigint counts as JS numbers instead of strings.
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(20, (v) => parseInt(v, 10));

let pool: pg.Pool | null = null;

/** DATABASE_URL as set, minus whitespace and wrapping quotes pasted in by accident. */
function databaseUrl(): string {
  return (process.env.DATABASE_URL ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

export function isDbConfigured(): boolean {
  return Boolean(databaseUrl());
}

function needsSsl(url: string): boolean {
  if (/sslmode=disable/.test(url)) return false;
  try {
    const host = new URL(url).hostname;
    return !['localhost', '127.0.0.1', '::1'].includes(host) && !host.endsWith('.local');
  } catch {
    return true;
  }
}

function stripSslMode(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch {
    return url;
  }
}

export function getPool(): pg.Pool {
  if (!isDbConfigured()) throw new DbNotConfiguredError();
  if (!pool) {
    const url = databaseUrl();
    const ssl = needsSsl(url);
    pool = new pg.Pool({
      // sslmode in the URL would override the ssl option below (and newer pg treats
      // "require" as full certificate verification), so it is removed and handled here.
      connectionString: ssl ? stripSslMode(url) : url,
      // Supabase's pooler certificate is not in Node's default CA bundle.
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX || (process.env.VERCEL ? 3 : 10)),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 8_000,
    });
    pool.on('error', (err) => console.error('Postgres pool error:', err));
  }
  return pool;
}

export class DbNotConfiguredError extends Error {
  constructor() {
    super('The database is not connected yet. Set DATABASE_URL in your environment variables.');
  }
}

/** Raised by our SQL functions with a message that is safe to show to the user. */
export function userFacingDbMessage(err: unknown): string | null {
  const e = err as { code?: string; message?: string };
  if (e && (e.code === 'P0001' || e.code === 'P0002') && e.message) return e.message;
  return null;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

export async function queryOne<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function transaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/* ------------------------------------------------------------------ */
/* Diagnostics: what we are connecting to and why it failed.           */
/* Never returns the password.                                         */
/* ------------------------------------------------------------------ */

export interface DbTarget {
  host: string | null;
  port: number | null;
  user: string | null;
  database: string | null;
  ssl: boolean;
  passwordSet: boolean;
  urlParsed: boolean;
  kind: 'supabase-transaction-pooler' | 'supabase-session-pooler' | 'supabase-direct' | 'other';
}

function parseTarget(): { target: DbTarget; password: string | null } {
  const url = databaseUrl();
  const empty: DbTarget = {
    host: null, port: null, user: null, database: null,
    ssl: needsSsl(url), passwordSet: false, urlParsed: false, kind: 'other',
  };
  try {
    const u = new URL(url);
    const password = u.password ? decodeURIComponent(u.password) : null;
    const host = u.hostname || null;
    const port = u.port ? Number(u.port) : 5432;
    let kind: DbTarget['kind'] = 'other';
    if (host?.endsWith('.pooler.supabase.com')) {
      kind = port === 6543 ? 'supabase-transaction-pooler' : 'supabase-session-pooler';
    } else if (host && /^db\.[a-z0-9]+\.supabase\.co$/.test(host)) {
      kind = 'supabase-direct';
    }
    return {
      password,
      target: {
        host,
        port,
        user: u.username ? decodeURIComponent(u.username) : null,
        database: u.pathname.replace(/^\//, '') || null,
        ssl: needsSsl(url),
        passwordSet: Boolean(password),
        urlParsed: true,
        kind,
      },
    };
  } catch {
    return { target: empty, password: null };
  }
}

/** Removes the password and any user:pass@ credentials from a piece of text. */
function redact(text: string, password: string | null): string {
  let out = text.replace(/\/\/[^/\s:@]*:[^@\s]*@/g, '//***:***@');
  if (password && password.length >= 3) out = out.split(password).join('***');
  const raw = databaseUrl();
  if (raw) out = out.split(raw).join('[DATABASE_URL]');
  return out;
}

function hintsFor(target: DbTarget, code: string | undefined, message: string): string[] {
  const hints: string[] = [];
  const m = message.toLowerCase();
  if (!target.urlParsed) {
    hints.push('DATABASE_URL is not a valid URL. Copy it again from Supabase > Connect, and URL-encode special characters in the password (for example @ becomes %40, # becomes %23).');
  }
  if (target.kind === 'supabase-direct') {
    hints.push('This is the direct host db.<ref>.supabase.co, which is IPv6-only and cannot be reached from Vercel. Use the "Transaction pooler" string from Supabase > Connect instead (host *.pooler.supabase.com, port 6543).');
  }
  if (target.kind === 'other' && /supabase/.test(databaseUrl())) {
    hints.push('The host read from DATABASE_URL is "' + (target.host ?? '') + '", not a Supabase host. If the password contains @ # / ? or :, the URL is being split in the wrong place; URL-encode the password.');
  }
  if (target.kind.startsWith('supabase-') && target.kind !== 'supabase-direct' && target.user && !/^postgres\.[a-z0-9]{20}$/.test(target.user)) {
    hints.push('On the Supabase pooler the user must be postgres.<project-ref> (for example postgres.abcdefghijklmnopqrst), not just "postgres".');
  }
  if (!target.passwordSet) hints.push('No password found in DATABASE_URL.');
  if (/\[your-password\]|\[|\]/.test(databaseUrl())) hints.push('DATABASE_URL still contains square brackets; replace [YOUR-PASSWORD] with the real password and remove the brackets.');
  if (code === '28P01' || m.includes('password authentication failed')) {
    hints.push('Wrong password. Reset it in Supabase > Project Settings > Database, then update DATABASE_URL in Vercel and redeploy.');
  }
  if (m.includes('tenant or user not found')) {
    hints.push('The pooler does not recognise this user or region. Check the user is postgres.<project-ref> and the host region matches the one shown in Supabase > Connect.');
  }
  if (code === 'ENOTFOUND') hints.push('The host name does not exist. Check for typos, or a password with unencoded special characters.');
  if (code === 'ENETUNREACH' || code === 'EHOSTUNREACH') hints.push('Network unreachable, usually the IPv6-only direct host. Use the Transaction pooler string.');
  if (code === 'ETIMEDOUT' || m.includes('timeout')) hints.push('Connection timed out. The project may be paused in Supabase (free projects pause after a week idle), or Network Restrictions in Supabase are blocking Vercel.');
  if (code === '3D000') hints.push('The database name in the URL does not exist; it should normally be "postgres".');
  if (code === '42P01') hints.push('Connected, but tables are missing. Run supabase/schema.sql and supabase/seed.sql in the Supabase SQL editor.');
  return hints;
}

/** A diagnostic that is safe to show publicly: no password, credentials redacted. */
export function dbErrorDiagnostic(err: unknown) {
  const { target, password } = parseTarget();
  const e = err as { code?: string; message?: string };
  const message = redact(String(e?.message ?? err), password).slice(0, 300);
  return {
    code: e?.code ?? null,
    message,
    target,
    hints: hintsFor(target, e?.code, message),
  };
}
