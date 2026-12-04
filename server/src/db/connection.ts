import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_SQL } from './schema.ts';

export class Database {
  public readonly raw: DatabaseSync;
  private txDepth = 0;
  private readonly stmtCache = new Map<string, StatementSync>();

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.raw = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
      this.raw.exec('PRAGMA synchronous = NORMAL;');
    }
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA cache_size = -16000;');
    this.raw.exec('PRAGMA temp_store = MEMORY;');
    this.raw.exec(SCHEMA_SQL);
  }

  private stmt(sql: string): StatementSync {
    let cached = this.stmtCache.get(sql);
    if (!cached) {
      if (this.stmtCache.size >= 256) {
        const oldestKey = this.stmtCache.keys().next().value;
        if (oldestKey !== undefined) this.stmtCache.delete(oldestKey);
      }
      cached = this.raw.prepare(sql);
      this.stmtCache.set(sql, cached);
    }
    return cached;
  }

  public all<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[] {
    const rows = this.stmt(sql).all(...params) as Record<string, unknown>[];
    return rows.map((row) => ({ ...row }) as T);
  }

  public get<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined {
    const row = this.stmt(sql).get(...params) as Record<string, unknown> | undefined;
    return row ? ({ ...row } as T) : undefined;
  }

  public run(sql: string, ...params: SQLInputValue[]): { changes: number; lastInsertRowid: number | bigint } {
    const res = this.stmt(sql).run(...params);
    return {
      changes: Number(res.changes),
      lastInsertRowid: res.lastInsertRowid,
    };
  }

  public transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const sp = `sp_${this.txDepth}`;
    this.raw.exec(isOuter ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.txDepth++;
    try {
      const result = fn();
      this.raw.exec(isOuter ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
      return result;
    } catch (err) {
      if (isOuter) {
        this.raw.exec('ROLLBACK');
      } else {
        this.raw.exec(`ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp}`);
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  public nextSequence(prefix: string): string {
    const year = new Date().getFullYear();
    const key = `${prefix}-${year}`;
    const existing = this.get<{ seq: number }>('SELECT seq FROM id_sequences WHERE prefix = ?', key);
    const next = existing ? existing.seq + 1 : 1;
    if (existing) {
      this.run('UPDATE id_sequences SET seq = ? WHERE prefix = ?', next, key);
    } else {
      this.run('INSERT INTO id_sequences (prefix, seq) VALUES (?, ?)', key, next);
    }
    return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
  }

  public close(): void {
    this.raw.close();
  }
}
