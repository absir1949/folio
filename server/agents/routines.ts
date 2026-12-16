/**
 * File-first Agent Routines store (`data/vault/agents/<agentId>/ROUTINES.json`)
 * and zero-dependency 5-field cron matcher.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  AGENT_ID_RE,
  type AgentRoutine,
  type CreateAgentRoutineBody,
  type UpdateAgentRoutineBody,
} from '../../shared/contracts.js';
import { VAULT_DIR } from '../storage.js';
import * as git from '../git.js';
import { badRequest, notFound } from '../errors.js';
import { DEFAULT_AGENTS_DIR, ensureAgentsInitialized, getAgent } from './store.js';

const ROUTINES_FILENAME = 'ROUTINES.json';

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  const parts = field.split(',');
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) return null;
    const [rangeStr, stepStr] = part.split('/');
    const step = stepStr !== undefined ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start: number;
    let end: number;
    if (rangeStr === '*') {
      start = min;
      end = max;
    } else if (rangeStr.includes('-')) {
      const [a, b] = rangeStr.split('-').map(Number);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) return null;
      start = a;
      end = b;
    } else {
      const val = Number(rangeStr);
      if (!Number.isInteger(val) || val < min || val > max) return null;
      start = val;
      end = stepStr !== undefined ? max : val;
    }

    for (let v = start; v <= end; v += step) {
      out.add(v);
    }
  }
  return out.size > 0 ? out : null;
}

export function isValidCron(expr: string): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = fields;
  return Boolean(
    parseCronField(minF, 0, 59) &&
      parseCronField(hourF, 0, 23) &&
      parseCronField(domF, 1, 31) &&
      parseCronField(monF, 1, 12) &&
      parseCronField(dowF, 0, 7),
  );
}

/**
 * Evaluates a standard 5-field cron expression (`min hour dom month dow`) against `date`
 * in local server time. Day-of-week accepts both 0 and 7 for Sunday.
 */
export function matchesCron(expr: string, date: Date): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = fields;
  const mins = parseCronField(minF, 0, 59);
  const hours = parseCronField(hourF, 0, 23);
  const doms = parseCronField(domF, 1, 31);
  const mons = parseCronField(monF, 1, 12);
  const dows = parseCronField(dowF, 0, 7);
  if (!mins || !hours || !doms || !mons || !dows) return false;
  if (dows.has(7)) dows.add(0);

  return (
    mins.has(date.getMinutes()) &&
    hours.has(date.getHours()) &&
    doms.has(date.getDate()) &&
    mons.has(date.getMonth() + 1) &&
    dows.has(date.getDay())
  );
}

function assertValidAgentId(agentId: string): string {
  if (!AGENT_ID_RE.test(agentId)) throw badRequest('Invalid agent id');
  return agentId;
}

function routinesFilePath(agentId: string, agentsDir: string): string {
  return path.join(agentsDir, agentId, ROUTINES_FILENAME);
}

async function tryCommitVault(agentsDir: string, message: string): Promise<void> {
  if (path.resolve(agentsDir) !== path.resolve(DEFAULT_AGENTS_DIR)) return;
  try {
    if (await git.isGitRepo(VAULT_DIR)) {
      await git.commitAll(VAULT_DIR, message, { name: 'Orbia', email: 'orbia@local' });
    }
  } catch {
    // Non-fatal: ROUTINES.json is already written on disk.
  }
}

async function readRoutinesRaw(agentId: string, agentsDir: string): Promise<AgentRoutine[]> {
  try {
    const raw = await fs.readFile(routinesFilePath(agentId, agentsDir), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AgentRoutine[]) : [];
  } catch {
    return [];
  }
}

async function writeRoutinesRaw(agentId: string, routines: AgentRoutine[], agentsDir: string, commitMsg: string): Promise<void> {
  await fs.writeFile(routinesFilePath(agentId, agentsDir), `${JSON.stringify(routines, null, 2)}\n`, 'utf8');
  await tryCommitVault(agentsDir, commitMsg);
}

export async function listAgentRoutines(agentId: string, agentsDir = DEFAULT_AGENTS_DIR): Promise<AgentRoutine[]> {
  assertValidAgentId(agentId);
  const agent = await getAgent(agentId, agentsDir);
  if (!agent) throw notFound('agent');
  return readRoutinesRaw(agentId, agentsDir);
}

export async function createAgentRoutine(
  agentId: string,
  input: CreateAgentRoutineBody,
  ownerUserId: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<AgentRoutine> {
  assertValidAgentId(agentId);
  const agent = await getAgent(agentId, agentsDir);
  if (!agent) throw notFound('agent');
  if (!isValidCron(input.schedule)) {
    throw badRequest('Invalid 5-field cron schedule (e.g. "0 9 * * *")');
  }
  const now = new Date().toISOString();
  const routine: AgentRoutine = {
    id: `rt-${randomUUID().slice(0, 8)}`,
    name: input.name.trim(),
    schedule: input.schedule.trim(),
    space: input.space.trim(),
    prompt: input.prompt.trim(),
    enabled: input.enabled ?? true,
    ownerUserId,
    lastRunAt: null,
    lastConversationId: null,
    createdAt: now,
    updatedAt: now,
  };
  const all = await readRoutinesRaw(agentId, agentsDir);
  all.push(routine);
  await writeRoutinesRaw(agentId, all, agentsDir, `agents: add routine ${routine.name} to ${agentId}`);
  return routine;
}

export async function updateAgentRoutine(
  agentId: string,
  routineId: string,
  patch: UpdateAgentRoutineBody,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<AgentRoutine> {
  assertValidAgentId(agentId);
  const agent = await getAgent(agentId, agentsDir);
  if (!agent) throw notFound('agent');
  if (patch.schedule !== undefined && !isValidCron(patch.schedule)) {
    throw badRequest('Invalid 5-field cron schedule (e.g. "0 9 * * *")');
  }
  const all = await readRoutinesRaw(agentId, agentsDir);
  const idx = all.findIndex((r) => r.id === routineId);
  if (idx < 0) throw notFound('routine');
  const current = all[idx]!;
  const updated: AgentRoutine = {
    ...current,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    schedule: patch.schedule !== undefined ? patch.schedule.trim() : current.schedule,
    space: patch.space !== undefined ? patch.space.trim() : current.space,
    prompt: patch.prompt !== undefined ? patch.prompt.trim() : current.prompt,
    enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
    updatedAt: new Date().toISOString(),
  };
  all[idx] = updated;
  await writeRoutinesRaw(agentId, all, agentsDir, `agents: update routine ${updated.name} on ${agentId}`);
  return updated;
}

export async function deleteAgentRoutine(
  agentId: string,
  routineId: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<void> {
  assertValidAgentId(agentId);
  const agent = await getAgent(agentId, agentsDir);
  if (!agent) throw notFound('agent');
  const all = await readRoutinesRaw(agentId, agentsDir);
  const next = all.filter((r) => r.id !== routineId);
  if (next.length === all.length) throw notFound('routine');
  await writeRoutinesRaw(agentId, next, agentsDir, `agents: delete routine ${routineId} from ${agentId}`);
}

export async function recordRoutineRun(
  agentId: string,
  routineId: string,
  conversationId: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<void> {
  const all = await readRoutinesRaw(agentId, agentsDir);
  const idx = all.findIndex((r) => r.id === routineId);
  if (idx < 0) return;
  all[idx] = {
    ...all[idx]!,
    lastRunAt: new Date().toISOString(),
    lastConversationId: conversationId,
  };
  await writeRoutinesRaw(agentId, all, agentsDir, `agents: record routine run ${routineId}`);
}

/** Lists all enabled routines across all agents (used by the background scheduler). */
export async function listAllEnabledRoutines(
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<Array<{ agentId: string; routine: AgentRoutine }>> {
  await ensureAgentsInitialized(agentsDir);
  const entries = await fs.readdir(agentsDir, { withFileTypes: true });
  const out: Array<{ agentId: string; routine: AgentRoutine }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !AGENT_ID_RE.test(entry.name)) continue;
    const routines = await readRoutinesRaw(entry.name, agentsDir);
    for (const routine of routines) {
      if (routine.enabled) out.push({ agentId: entry.name, routine });
    }
  }
  return out;
}
