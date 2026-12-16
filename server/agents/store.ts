/**
 * File-first unified Agent store (`data/vault/agents/<id>/`).
 *
 * Every agent is a directory containing:
 * - `AGENT.md`  — YAML frontmatter (name, role, color, description, scope, spaces, runtime, externalEndpoint, isDefault)
 *                 followed by the Markdown instructions / persona body.
 * - `MEMORY.md` — Long-term memory, learned preferences, and self-reflection notes.
 *
 * On first access when `agents/` does not exist yet, four starter agents
 * (`host`, `red_team`, `first_principles`, `consistency`) are materialized so
 * Discussions work out of the box and every persona is immediately editable.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import yaml from 'js-yaml';
import {
  AGENT_ID_RE,
  type AgentDetail,
  type AgentRuntime,
  type AgentScope,
  type AgentSummary,
  type CreateAgentBody,
  type UpdateAgentBody,
} from '../../shared/contracts.js';
import { VAULT_DIR } from '../storage.js';
import * as git from '../git.js';
import { badRequest, conflict, notFound } from '../errors.js';

export const DEFAULT_AGENTS_DIR = path.join(VAULT_DIR, 'agents');

interface StarterAgentSeed {
  id: string;
  name: string;
  role: string;
  color: string;
  description: string;
  scope: AgentScope;
  spaces: string[];
  runtime: AgentRuntime;
  isDefault?: boolean;
  instructions: string;
  memory: string;
}

export const STARTER_AGENTS: readonly StarterAgentSeed[] = [
  {
    id: 'host',
    name: 'Host',
    role: 'Discussion lead',
    color: '#2563eb',
    description: 'Guides discussions from rough ideas to clear decisions and updates space docs when asked.',
    scope: 'global',
    spaces: [],
    runtime: 'builtin',
    isDefault: true,
    instructions:
      'Lead the discussion clearly and pragmatically. Help the user clarify intent, weigh trade-offs, and turn conclusions into clean space documents when asked.',
    memory: '# Memory\n\nRecord durable preferences, recurring patterns, and lessons learned here.\n',
  },
  {
    id: 'red_team',
    name: 'Red Team',
    role: 'Adversarial critic',
    color: '#dc2626',
    description: 'Finds fatal assumptions, concrete counterexamples, and failure modes. No flattery.',
    scope: 'global',
    spaces: [],
    runtime: 'builtin',
    instructions:
      'You are speaking for ONE turn as the Red Team agent in this discussion. ' +
      'Do NOT praise or flatter the user. Do NOT nitpick wording. ' +
      'Identify the 2-3 most critical hidden assumptions, concrete counterexamples, or failure modes in the current idea or linked docs. ' +
      'Be sharp, structured, and concise. Do not modify any documents unless explicitly asked.',
    memory: '# Memory\n\nRecurring blind spots and failure patterns to watch for.\n',
  },
  {
    id: 'first_principles',
    name: 'First Principles',
    role: 'Root-cause thinker',
    color: '#7c3aed',
    description: 'Strips away conventions and checks whether we are solving the real underlying problem.',
    scope: 'global',
    spaces: [],
    runtime: 'builtin',
    instructions:
      'You are speaking for ONE turn as the First Principles agent in this discussion. ' +
      'Strip away industry conventions and surface-level UI details. ' +
      'Identify the irreducible physical or human constraints, question whether the problem is framed at the right level, and propose the simplest minimal model. ' +
      'Be clear and structured. Do not modify any documents unless explicitly asked.',
    memory: '# Memory\n\nCore mental models and invariant constraints.\n',
  },
  {
    id: 'consistency',
    name: 'Consistency',
    role: 'Space memory guard',
    color: '#d97706',
    description: 'Checks the current discussion against existing space docs to catch contradictions.',
    scope: 'global',
    spaces: [],
    runtime: 'builtin',
    instructions:
      'You are speaking for ONE turn as the Consistency agent in this discussion. ' +
      'Use your read/search tools to inspect relevant pages in the current space and compare them against the current discussion. ' +
      'Point out any contradictions, outdated terms, conflicting decisions, or stale docs that would become toxic context. ' +
      'Cite the exact page titles. Do not modify any documents unless explicitly asked.',
    memory: '# Memory\n\nKey architectural invariants and naming conventions to enforce.\n',
  },
];

const DEFAULT_COLOR = '#2563eb';
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function assertValidAgentId(id: string): string {
  if (!AGENT_ID_RE.test(id)) {
    throw badRequest('Invalid agent id');
  }
  return id;
}

export function slugifyAgentId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (slug && AGENT_ID_RE.test(slug)) return slug;
  return `agent-${Date.now().toString(36)}`;
}

export function serializeAgentFile(meta: Omit<AgentSummary, 'id'>, instructions: string): string {
  const fm: Record<string, unknown> = {
    name: meta.name,
    role: meta.role,
    color: meta.color,
    description: meta.description,
    scope: meta.scope,
    spaces: meta.scope === 'spaces' ? [...new Set(meta.spaces)] : [],
    runtime: meta.runtime,
  };
  if (meta.runtime === 'external' && meta.externalEndpoint) {
    fm.externalEndpoint = meta.externalEndpoint;
  }
  if (meta.isDefault) {
    fm.isDefault = true;
  }
  const dumped = yaml.dump(fm, { lineWidth: 120, noRefs: true }).trimEnd();
  const body = instructions.trim();
  return body ? `---\n${dumped}\n---\n\n${body}\n` : `---\n${dumped}\n---\n`;
}

export function parseAgentFile(id: string, raw: string): { summary: AgentSummary; instructions: string } {
  let frontmatter: Record<string, unknown> = {};
  let body = raw;
  const match = FRONTMATTER_RE.exec(raw);
  if (match) {
    try {
      const loaded = yaml.load(match[1]);
      if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
        frontmatter = loaded as Record<string, unknown>;
      }
    } catch {
      // Malformed YAML falls back to safe defaults while preserving raw body.
    }
    body = match[2];
  }
  const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : fallback);
  const scope: AgentScope = frontmatter.scope === 'spaces' ? 'spaces' : 'global';
  const runtime: AgentRuntime = frontmatter.runtime === 'external' ? 'external' : 'builtin';
  const spaces = Array.isArray(frontmatter.spaces)
    ? frontmatter.spaces.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim())
    : [];
  const rawColor = str(frontmatter.color);
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : DEFAULT_COLOR;
  const externalEndpoint = str(frontmatter.externalEndpoint) || null;
  const summary: AgentSummary = {
    id,
    name: str(frontmatter.name) || id,
    role: str(frontmatter.role) || 'Agent',
    color,
    description: str(frontmatter.description),
    scope,
    spaces: scope === 'spaces' ? [...new Set(spaces)] : [],
    runtime,
    externalEndpoint: runtime === 'external' ? externalEndpoint : null,
    isDefault: frontmatter.isDefault === true,
  };
  return { summary, instructions: body.trim() };
}

async function dirExists(dir: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dir);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function tryCommitVault(agentsDir: string, message: string): Promise<void> {
  if (path.resolve(agentsDir) !== path.resolve(DEFAULT_AGENTS_DIR)) return;
  try {
    if (await git.isGitRepo(VAULT_DIR)) {
      await git.commitAll(VAULT_DIR, message, { name: 'Orbia', email: 'orbia@local' });
    }
  } catch {
    // Non-fatal: files on disk are already updated.
  }
}

/**
 * Ensures `agents/` exists on disk; when brand-new, seeds the four starter
 * agents so Discussions have editable file-first personas right away.
 */
export async function ensureAgentsInitialized(agentsDir = DEFAULT_AGENTS_DIR): Promise<void> {
  if (await dirExists(agentsDir)) return;
  await fs.mkdir(agentsDir, { recursive: true });
  for (const seed of STARTER_AGENTS) {
    const dir = path.join(agentsDir, seed.id);
    await fs.mkdir(dir, { recursive: true });
    const content = serializeAgentFile(
      {
        name: seed.name,
        role: seed.role,
        color: seed.color,
        description: seed.description,
        scope: seed.scope,
        spaces: seed.spaces,
        runtime: seed.runtime,
        externalEndpoint: null,
        isDefault: seed.isDefault,
      },
      seed.instructions,
    );
    await fs.writeFile(path.join(dir, 'AGENT.md'), content, 'utf8');
    await fs.writeFile(path.join(dir, 'MEMORY.md'), seed.memory, 'utf8');
  }
  await tryCommitVault(agentsDir, 'agents: initialize default agents');
}

async function readAgentFromDir(agentsDir: string, id: string): Promise<Omit<AgentDetail, 'recentSessions'> | null> {
  const dir = path.join(agentsDir, id);
  const agentPath = path.join(dir, 'AGENT.md');
  let raw: string;
  let mtime: Date;
  try {
    const [text, stat] = await Promise.all([fs.readFile(agentPath, 'utf8'), fs.stat(agentPath)]);
    raw = text;
    mtime = stat.mtime;
  } catch {
    return null;
  }
  let memory = '';
  try {
    const [memText, memStat] = await Promise.all([
      fs.readFile(path.join(dir, 'MEMORY.md'), 'utf8'),
      fs.stat(path.join(dir, 'MEMORY.md')),
    ]);
    memory = memText;
    if (memStat.mtime > mtime) mtime = memStat.mtime;
  } catch {
    memory = '';
  }
  const { summary, instructions } = parseAgentFile(id, raw);
  return {
    ...summary,
    instructions,
    memory,
    updatedAt: mtime.toISOString(),
  };
}

export async function listAgents(
  options?: { space?: string },
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<AgentSummary[]> {
  await ensureAgentsInitialized(agentsDir);
  const entries = await fs.readdir(agentsDir, { withFileTypes: true });
  const results: AgentSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !AGENT_ID_RE.test(entry.name)) continue;
    const loaded = await readAgentFromDir(agentsDir, entry.name);
    if (!loaded) continue;
    if (options?.space) {
      if (loaded.scope === 'spaces' && !loaded.spaces.includes(options.space)) continue;
    }
    const { instructions: _i, memory: _m, updatedAt: _u, ...summary } = loaded;
    results.push(summary);
  }
  // Default agent first, then alphabetical by name.
  results.sort((a, b) => {
    if (a.isDefault && !b.isDefault) return -1;
    if (!a.isDefault && b.isDefault) return 1;
    return a.name.localeCompare(b.name);
  });
  return results;
}

export async function getAgent(
  id: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<Omit<AgentDetail, 'recentSessions'> | null> {
  assertValidAgentId(id);
  await ensureAgentsInitialized(agentsDir);
  return readAgentFromDir(agentsDir, id);
}

export async function createAgent(
  input: CreateAgentBody,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<Omit<AgentDetail, 'recentSessions'>> {
  await ensureAgentsInitialized(agentsDir);
  const baseId = input.id ? assertValidAgentId(input.id) : slugifyAgentId(input.name);
  let id = baseId;
  if (await dirExists(path.join(agentsDir, id))) {
    if (input.id) throw conflict(`Agent "${id}" already exists`);
    id = `${baseId.slice(0, 52)}-${Date.now().toString(36).slice(-4)}`;
  }
  const dir = path.join(agentsDir, id);
  await fs.mkdir(dir, { recursive: true });
  const scope: AgentScope = input.scope ?? 'global';
  const runtime: AgentRuntime = input.runtime ?? 'builtin';
  const meta: Omit<AgentSummary, 'id'> = {
    name: input.name.trim(),
    role: input.role?.trim() || 'Specialist',
    color: input.color ?? DEFAULT_COLOR,
    description: input.description?.trim() || '',
    scope,
    spaces: scope === 'spaces' ? [...new Set(input.spaces ?? [])] : [],
    runtime,
    externalEndpoint: runtime === 'external' ? (input.externalEndpoint?.trim() || null) : null,
    isDefault: false,
  };
  const instructions = input.instructions ?? `You are ${meta.name}. Assist the user according to your role: ${meta.role}.`;
  const memory = input.memory ?? '# Memory\n\n';
  await fs.writeFile(path.join(dir, 'AGENT.md'), serializeAgentFile(meta, instructions), 'utf8');
  await fs.writeFile(path.join(dir, 'MEMORY.md'), memory, 'utf8');
  await tryCommitVault(agentsDir, `agents: create ${id}`);
  return (await readAgentFromDir(agentsDir, id))!;
}

export async function updateAgent(
  id: string,
  patch: UpdateAgentBody,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<Omit<AgentDetail, 'recentSessions'>> {
  assertValidAgentId(id);
  await ensureAgentsInitialized(agentsDir);
  const current = await readAgentFromDir(agentsDir, id);
  if (!current) throw notFound('agent');
  const scope: AgentScope = patch.scope ?? current.scope;
  const runtime: AgentRuntime = patch.runtime ?? current.runtime;
  const nextMeta: Omit<AgentSummary, 'id'> = {
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    role: patch.role !== undefined ? patch.role.trim() : current.role,
    color: patch.color !== undefined ? patch.color : current.color,
    description: patch.description !== undefined ? patch.description.trim() : current.description,
    scope,
    spaces: scope === 'spaces' ? [...new Set(patch.spaces ?? current.spaces)] : [],
    runtime,
    externalEndpoint:
      runtime === 'external'
        ? (patch.externalEndpoint !== undefined ? (patch.externalEndpoint?.trim() || null) : current.externalEndpoint ?? null)
        : null,
    isDefault: patch.isDefault !== undefined ? patch.isDefault : current.isDefault,
  };
  const nextInstructions = patch.instructions !== undefined ? patch.instructions : current.instructions;
  const nextMemory = patch.memory !== undefined ? patch.memory : current.memory;
  const dir = path.join(agentsDir, id);
  await fs.writeFile(path.join(dir, 'AGENT.md'), serializeAgentFile(nextMeta, nextInstructions), 'utf8');
  if (patch.memory !== undefined) {
    await fs.writeFile(path.join(dir, 'MEMORY.md'), nextMemory, 'utf8');
  }
  await tryCommitVault(agentsDir, `agents: update ${id}`);
  return (await readAgentFromDir(agentsDir, id))!;
}

export async function deleteAgent(id: string, agentsDir = DEFAULT_AGENTS_DIR): Promise<void> {
  assertValidAgentId(id);
  await ensureAgentsInitialized(agentsDir);
  const current = await readAgentFromDir(agentsDir, id);
  if (!current) throw notFound('agent');
  if (current.isDefault) {
    throw badRequest('Cannot delete the default agent');
  }
  await fs.rm(path.join(agentsDir, id), { recursive: true, force: true });
  await tryCommitVault(agentsDir, `agents: delete ${id}`);
}

/** Appends a concise durable lesson or preference to `agents/<id>/MEMORY.md`. */
export async function appendAgentMemory(
  id: string,
  entry: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<string> {
  assertValidAgentId(id);
  await ensureAgentsInitialized(agentsDir);
  const current = await readAgentFromDir(agentsDir, id);
  if (!current) throw notFound('agent');
  const cleaned = entry.trim();
  if (!cleaned) throw badRequest('Memory entry must not be empty');
  const stamp = new Date().toISOString().slice(0, 10);
  const line = `- [${stamp}] ${cleaned.replace(/\s*\n\s*/g, ' ')}`;
  const base = current.memory.trim() ? current.memory.trimEnd() : '# Memory';
  const next = `${base}\n${line}\n`;
  await fs.writeFile(path.join(agentsDir, id, 'MEMORY.md'), next, 'utf8');
  await tryCommitVault(agentsDir, `agents: append memory to ${id}`);
  return next;
}

/**
 * Resolves an agent turn for the built-in assistant runtime:
 * - For the default Host (or omitted id), passes the message cleanly (including
 *   any non-empty custom memory/instructions when customized beyond empty).
 * - For a specialist agent, prepends its `AGENT.md` instructions and non-empty
 *   `MEMORY.md` notes for that single turn.
 */
export async function resolveAgentTurn(
  agentId: string | null | undefined,
  message: string,
  agentsDir = DEFAULT_AGENTS_DIR,
): Promise<{ modelMessage: string; speakerAgentId: string | null }> {
  if (!agentId) return { modelMessage: message, speakerAgentId: null };
  if (!AGENT_ID_RE.test(agentId)) return { modelMessage: message, speakerAgentId: null };
  const agent = await getAgent(agentId, agentsDir);
  if (!agent) return { modelMessage: message, speakerAgentId: null };
  if (agent.isDefault) {
    return { modelMessage: message, speakerAgentId: null };
  }
  const parts: string[] = [`[Agent turn: ${agent.name} — ${agent.role}]`];
  if (agent.instructions.trim()) {
    parts.push(agent.instructions.trim());
  }
  const memStripped = agent.memory
    .replace(/^#\s+Memory\s*/i, '')
    .trim();
  if (memStripped) {
    parts.push(`[Agent memory]\n${memStripped}`);
  }
  return {
    modelMessage: `${parts.join('\n\n')}\n\n---\nUser request:\n${message}`,
    speakerAgentId: agent.id,
  };
}
