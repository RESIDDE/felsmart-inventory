// One request's view of the database: a transaction shared by the group (staff, sign-ins) and one business.
//
// Each business lives in its own schema (felsmart, sunny, agro, properties) and staff in felsmart_group, so the same
// table names (sales, activity, app_settings…) exist once per business. A Db is bound to one schema and switches the
// transaction's search_path to it before each query when the other one ran last.
//
// SQL is written with ? placeholders (turned into $1, $2…), as in the rest of this code.

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Row = Record<string, any>;

export interface Shared {
  tx: any;              // postgres.js transaction
  schema: string | null; // the search_path in force
  /** What this request logged (core.log), in every schema: it goes into the group's audit log when the request succeeds. */
  events: { schema: string; actor: string; action: string; summary: string; refType: string | null; refId: number | null }[];
}

const placeholders = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

const cache = new Map<string, string>();

export class Db {
  actor = "System";
  settingsCache: Record<string, string> | null = null;

  shared: Shared;
  schema: string;

  constructor(shared: Shared, schema: string) {
    this.shared = shared;
    this.schema = schema;
  }

  async use() {
    if (this.shared.schema !== this.schema) {
      await this.shared.tx.unsafe(`SET LOCAL search_path TO ${this.schema}`);
      this.shared.schema = this.schema;
    }
  }

  /** Every row of a query, as objects keyed by column name. */
  async rows(sql: string, ...args: any[]): Promise<Row[]> {
    await this.use();
    let q = cache.get(sql);
    if (q === undefined) {
      q = placeholders(sql);
      cache.set(sql, q);
    }
    const params = args.map((a) => (a === undefined ? null : a));
    const result = await this.shared.tx.unsafe(q, params);
    return Array.from(result as Row[]).map((r) => ({ ...r }));
  }

  async run(sql: string, ...args: any[]): Promise<void> {
    await this.rows(sql, ...args);
  }

  async one(sql: string, ...args: any[]): Promise<Row | null> {
    const r = await this.rows(sql, ...args);
    return r.length ? r[0] : null;
  }

  async scalar(sql: string, ...args: any[]): Promise<any> {
    const r = await this.one(sql, ...args);
    return r ? Object.values(r)[0] : null;
  }

  /** Run an INSERT … RETURNING id and give the new id. */
  async insert(sql: string, ...args: any[]): Promise<number> {
    const r = await this.one(sql + " RETURNING id", ...args);
    return r!.id;
  }
}

export function makeShared(tx: any): Shared {
  return { tx, schema: null, events: [] };
}

/** The next document or stock number, e.g. INV-0042. Numbers are never reused, even after a void. */
export async function nextNumber(con: Db, name: string, prefix: string, width = 4): Promise<string> {
  const n = await con.scalar(
    "INSERT INTO counters (name, next) VALUES (?, 2) ON CONFLICT (name) DO UPDATE SET next = counters.next + 1 RETURNING next - 1 AS n",
    name,
  );
  return `${prefix}-${String(n).padStart(width, "0")}`;
}
