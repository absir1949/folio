import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createAgentRoutine,
  deleteAgentRoutine,
  isValidCron,
  listAgentRoutines,
  listAllEnabledRoutines,
  matchesCron,
  recordRoutineRun,
  updateAgentRoutine,
} from './routines.js';

const tempDirs: string[] = [];

async function makeTempAgentsDir(): Promise<string> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orbia-routines-test-'));
  tempDirs.push(base);
  return path.join(base, 'agents');
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('cron matcher', () => {
  it('validates and matches 5-field cron expressions', () => {
    expect(isValidCron('0 9 * * *')).toBe(true);
    expect(isValidCron('*/15 8-18 * * 1-5')).toBe(true);
    expect(isValidCron('invalid')).toBe(false);
    expect(isValidCron('60 9 * * *')).toBe(false);

    // 2026-12-16 is a Wednesday (dow = 3)
    const wed9am = new Date(2026, 11, 16, 9, 0, 0);
    expect(matchesCron('0 9 * * *', wed9am)).toBe(true);
    expect(matchesCron('0 9 * * 1-5', wed9am)).toBe(true);
    expect(matchesCron('0 9 * * 0,6', wed9am)).toBe(false);
    expect(matchesCron('*/15 * * * *', wed9am)).toBe(true);
    expect(matchesCron('30 9 * * *', wed9am)).toBe(false);
  });
});

describe('file-first agent routines store', () => {
  it('creates, updates, records runs, and deletes routines in ROUTINES.json', async () => {
    const dir = await makeTempAgentsDir();

    const created = await createAgentRoutine(
      'host',
      {
        name: 'Daily Product Tweet',
        schedule: '0 9 * * *',
        space: 'orbia',
        prompt: 'Draft one concise tweet from recent journal notes.',
      },
      'user-1',
      dir,
    );
    expect(created.enabled).toBe(true);
    expect(created.ownerUserId).toBe('user-1');

    const listed = await listAgentRoutines('host', dir);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.name).toBe('Daily Product Tweet');

    await recordRoutineRun('host', created.id, 'conv-99', dir);
    const updated = await updateAgentRoutine('host', created.id, { enabled: false }, dir);
    expect(updated.enabled).toBe(false);
    expect(updated.lastConversationId).toBe('conv-99');

    expect(await listAllEnabledRoutines(dir)).toHaveLength(0);

    await deleteAgentRoutine('host', created.id, dir);
    expect(await listAgentRoutines('host', dir)).toHaveLength(0);
  });
});
