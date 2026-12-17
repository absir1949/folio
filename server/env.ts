/**
 * Minimal .env loader — no `dotenv` dependency (none is preinstalled).
 * Populates process.env for any key not already set there, so a real
 * environment variable always wins over the .env file. Synchronous and
 * idempotent so it's safe to call at the top of any entry point
 * (server/index.ts, db/migrate.ts, test setup) before anything else reads
 * process.env.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

let loaded = false;

export function loadEnv(): void {
  if (loaded) return;
  loaded = true;

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(root, '.env'), 'utf8');
  } catch {
    return; // no .env file present; rely on real environment variables only
  }

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (quoted) value = value.slice(1, -1);
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

/**
 * Read `ORBIA_<name>`. When that variable is absent, read `FOLIO_<name>`.
 * An empty string is a real value and blocks the legacy variable.
 */
export function orbiaEnv(name: string): string | undefined {
  const modern = `ORBIA_${name}`;
  if (process.env[modern] !== undefined) return process.env[modern];
  return process.env[`FOLIO_${name}`];
}

/** Set the current name and drop the legacy one so a later read cannot see a stale FOLIO_* value. */
export function setOrbiaEnv(name: string, value: string): void {
  process.env[`ORBIA_${name}`] = value;
  delete process.env[`FOLIO_${name}`];
}

export function deleteOrbiaEnv(name: string): void {
  delete process.env[`ORBIA_${name}`];
  delete process.env[`FOLIO_${name}`];
}

/** Put back a value read from orbiaEnv. An absent value clears both spellings. */
export function restoreOrbiaEnv(name: string, value: string | undefined): void {
  if (value === undefined) deleteOrbiaEnv(name);
  else setOrbiaEnv(name, value);
}

/**
 * Read `name`. A name that starts with `ORBIA_` or `FOLIO_` goes through
 * orbiaEnv, so either spelling works and `ORBIA_` wins, including when it is empty.
 */
export function readEnv(name: string): string | undefined {
  const prefixed = /^(?:ORBIA_|FOLIO_)(.*)$/.exec(name);
  if (prefixed) return orbiaEnv(prefixed[1]);
  return process.env[name];
}
