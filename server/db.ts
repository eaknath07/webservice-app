import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { readFile, readdir } from 'node:fs/promises';

export type DB = EntityManager;
export function database(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is required');
  const parsed = new URL(url);
  const connection = process.env.PG_SOCKET ? {
    host:process.env.PG_SOCKET, port:Number(parsed.port || '5432'),
    username:decodeURIComponent(parsed.username), password:decodeURIComponent(parsed.password),
    database:decodeURIComponent(parsed.pathname.slice(1)),
  } : {url};
  return new DataSource({type:'postgres', ...connection, synchronize:false, extra:{max:10}});
}
export async function migrate(source:DataSource) {
  const directory = new URL('../../db/', import.meta.url);
  await source.transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(69112038)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const name of (await readdir(directory)).filter(x => /^\d+_\w+\.sql$/.test(x)).sort()) {
      if ((await db.query('SELECT name FROM schema_migrations WHERE name=$1',[name])).length) continue;
      await db.query(await readFile(new URL(name,directory),'utf8'));
      await db.query('INSERT INTO schema_migrations(name) VALUES($1)',[name]);
    }
  });
}
