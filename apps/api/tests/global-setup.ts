/**
 * Arranque global de las pruebas de integración de la API:
 *  1. Inicia un PostgreSQL embebido en el puerto 55433 (datos en .data/test-pg).
 *  2. Recrea la base `ahorritosrd_test` desde cero.
 *  3. Aplica las migraciones reales con `prisma migrate deploy`.
 *
 * No requiere Docker ni una instalación local de PostgreSQL.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(here, '..');
const repoRoot = resolve(apiRoot, '../..');
const dataDir = resolve(repoRoot, '.data/test-pg');
const port = Number(process.env.TEST_DB_PORT ?? 55433);
const database = 'ahorritosrd_test';
const testDatabaseUrl = `postgresql://postgres:password@localhost:${port}/${database}?schema=public`;

let pg: EmbeddedPostgres | null = null;

export async function setup(): Promise<void> {
  const alreadyInitialised = existsSync(resolve(dataDir, 'PG_VERSION'));
  pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: 'postgres',
    password: 'password',
    persistent: true,
    autoRehydrateSymlinks: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
    onError: () => undefined,
  });

  if (!alreadyInitialised) await pg.initialise();
  await pg.start();

  const client = pg.getPgClient('postgres');
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  } finally {
    await client.end();
  }
  await pg.createDatabase(database);

  const prismaCli = resolve(apiRoot, 'node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: 'pipe',
  });

  process.env.TEST_DATABASE_URL = testDatabaseUrl;
}

export async function teardown(): Promise<void> {
  if (!pg) return;
  try {
    await pg.stop();
  } catch {
    // El proceso ya pudo haberse detenido.
  }
  pg = null;
}
