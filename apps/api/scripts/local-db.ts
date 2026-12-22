/**
 * PostgreSQL local sin Docker ni instalación: usa el binario embebido de
 * `embedded-postgres` y guarda los datos en `.data/pg` (ignorado por git).
 *
 *   pnpm db:local   →  postgresql://postgres:password@localhost:5433/ahorritosrd
 *
 * Los datos son persistentes entre reinicios. Mezcla UTF-8 y locale "C" para
 * evitar problemas de codificación en Windows.
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const databaseDir = resolve(repoRoot, '.data/pg');
const port = Number(process.env.LOCAL_DB_PORT ?? 5433);
const user = 'postgres';
const password = 'password';
const database = process.env.LOCAL_DB_NAME ?? 'ahorritosrd';

const alreadyInitialised = existsSync(resolve(databaseDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({
  databaseDir,
  port,
  user,
  password,
  persistent: true,
  autoRehydrateSymlinks: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => undefined,
  onError: () => undefined,
});

async function main(): Promise<void> {
  if (!alreadyInitialised) {
    console.log('[db] Inicializando clúster PostgreSQL local en .data/pg ...');
    await pg.initialise();
  }

  try {
    await pg.start();
  } catch (error) {
    console.error(
      `[db] No se pudo iniciar PostgreSQL en el puerto ${port}. ¿Ya hay otra instancia corriendo?`,
    );
    throw error;
  }

  const client = pg.getPgClient('postgres');
  await client.connect();
  try {
    const result = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (result.rowCount === 0) {
      await pg.createDatabase(database);
      console.log(`[db] Base de datos "${database}" creada.`);
    }
  } finally {
    await client.end();
  }

  console.log(
    `[db] PostgreSQL listo en postgresql://${user}:${password}@localhost:${port}/${database}`,
  );
  console.log('[db] Presiona Ctrl+C para detenerlo.');

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log('\n[db] Deteniendo PostgreSQL local...');
    try {
      await pg.stop();
    } catch {
      // El proceso ya pudo haberse detenido.
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((error: unknown) => {
  console.error('[db] Error:', error);
  process.exit(1);
});
