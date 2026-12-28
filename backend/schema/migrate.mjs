import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const directory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(directory, '../..');

export function sortSnapshot(snapshot) {
  for (const key of ['collections', 'fields', 'systemFields', 'relations']) {
    if (!snapshot[key]) continue;
    snapshot[key].sort((a, b) => `${a.collection}.${a.field ?? ''}`.localeCompare(`${b.collection}.${b.field ?? ''}`, 'en'));
  }
  return snapshot;
}

export function summarizeDiff(diff) {
  return Object.entries(diff ?? {}).flatMap(([kind, entries]) =>
    entries.map(entry => `${kind}: ${entry.collection}${entry.field ? `.${entry.field}` : ''} (${[...new Set(entry.diff.map(change => change.kind))].join(',')})`));
}

export function hasDeletions(diff) {
  // Removing a property in field metadata is not the same as dropping a column.
  return Object.values(diff ?? {}).some(entries => entries.some(entry =>
    entry.diff.some(change => change.kind === 'D' && !(change.path?.length))));
}

function runSql(name) {
  const sql = readFileSync(resolve(directory, name), 'utf8');
  const psql = ['-v', 'ON_ERROR_STOP=1', '-U', process.env.POSTGRES_USER ?? process.env.PGUSER ?? 'directus', '-d', process.env.POSTGRES_DB ?? process.env.PGDATABASE ?? 'directus'];
  const direct = process.env.SCHEMA_PSQL_DIRECT === 'true';
  const command = direct ? 'psql' : 'docker';
  const args = direct ? psql : ['compose', '--project-directory', projectRoot, '-f', resolve(projectRoot, 'docker-compose.yml'), 'exec', '-T', 'database', 'psql', ...psql];
  const result = spawnSync(command, args, { cwd: projectRoot, input: sql, encoding: 'utf8', env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${name} failed: ${result.stderr || result.stdout}`);
  console.log(`[schema] ${name}: OK`);
}

export async function migrate(args = process.argv.slice(2)) {
  try { process.loadEnvFile(resolve(projectRoot, '.env')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const allowed = ['--apply', '--check', '--export', '--allow-destructive'];
  if (args.some(arg => !allowed.includes(arg)) || args.filter(arg => ['--apply', '--check', '--export'].includes(arg)).length !== 1) {
    throw new Error('Usage: node backend/schema/migrate.mjs --check | --apply [--allow-destructive] | --export');
  }
  const base = (process.env.SCHEMA_DIRECTUS_URL ?? `http://localhost:${process.env.DIRECTUS_PORT ?? 8055}`).replace(/\/+$/, '');
  let token = process.env.DIRECTUS_TOKEN;
  async function request(path, body) {
    const response = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}: ${await response.text()}`);
    return response.status === 204 ? null : (await response.json()).data;
  }
  if (!token) {
    const login = await request('/auth/login', {
      email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD,
    });
    token = login.access_token;
  }
  const targetPath = resolve(directory, 'schema.json');
  if (args.includes('--export')) {
    const snapshot = sortSnapshot(await request('/schema/snapshot'));
    writeFileSync(targetPath, JSON.stringify(snapshot, null, 2) + '\n');
    console.log(`[schema] Exported ${snapshot.collections.length} collections to schema.json`);
    return;
  }
  const target = JSON.parse(readFileSync(targetPath, 'utf8'));
  // Check compatibility before SQL changes. Never bypass version/vendor/hash checks.
  await request('/schema/diff', target);
  if (args.includes('--apply')) runSql('prepare.sql');
  const delta = await request('/schema/diff', target);
  const summary = summarizeDiff(delta?.diff);
  for (const line of summary) console.log(`[schema] ${line}`);
  if (summary.length && args.includes('--check')) {
    process.exitCode = 1;
    return;
  }
  if (summary.length) {
    if (hasDeletions(delta.diff) && !args.includes('--allow-destructive')) {
      throw new Error('Schema would drop collections or fields. Review --check output, back up data, then use --apply --allow-destructive for intentional removals.');
    }
    await request('/schema/apply', delta);
    console.log('[schema] Schema applied.');
  } else console.log('[schema] Schema is up to date.');
  if (args.includes('--apply')) {
    runSql('backfill.sql');
    runSql('indexes.sql');
    const remaining = summarizeDiff((await request('/schema/diff', target))?.diff);
    if (remaining.length) throw new Error(`Schema still differs after migration: ${remaining.join(', ')}`);
    console.log('[schema] Migration complete; no schema drift.');
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  migrate().catch(error => { console.error(`[schema] ${error.message}`); process.exitCode = 1; });
}
