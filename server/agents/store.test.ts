import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  resolveAgentTurn,
  updateAgent,
} from './store.js';

const tempDirs: string[] = [];

async function makeTempAgentsDir(): Promise<string> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-agents-test-'));
  tempDirs.push(base);
  return path.join(base, 'agents');
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('file-first agents store', () => {
  it('seeds starter agents on first access and supports space scope filtering', async () => {
    const dir = await makeTempAgentsDir();
    const initial = await listAgents(undefined, dir);
    expect(initial.map((a) => a.id)).toContain('host');
    expect(initial.map((a) => a.id)).toContain('red_team');
    expect(initial[0]?.isDefault).toBe(true);

    const created = await createAgent(
      {
        name: 'Product Designer',
        role: 'UX critique',
        scope: 'spaces',
        spaces: ['orbia'],
        runtime: 'external',
        externalEndpoint: 'https://agent.example.com/ux',
        instructions: 'Focus on user flow simplicity.',
        memory: '# Memory\n\nPrefer wide canvases over narrow sidebars.',
      },
      dir,
    );
    expect(created.id).toBe('product-designer');
    expect(created.runtime).toBe('external');
    expect(created.externalEndpoint).toBe('https://agent.example.com/ux');

    const orbiaAgents = await listAgents({ space: 'orbia' }, dir);
    expect(orbiaAgents.some((a) => a.id === 'product-designer')).toBe(true);

    const otherAgents = await listAgents({ space: 'other-space' }, dir);
    expect(otherAgents.some((a) => a.id === 'product-designer')).toBe(false);
  });

  it('updates AGENT.md and MEMORY.md and injects both into specialist turns', async () => {
    const dir = await makeTempAgentsDir();
    await listAgents(undefined, dir);

    const updated = await updateAgent(
      'red_team',
      {
        role: 'Ruthless critic',
        instructions: 'Attack the single weakest assumption.',
        memory: '# Memory\n\nAlways check multi-tenant isolation.',
      },
      dir,
    );
    expect(updated.role).toBe('Ruthless critic');

    const loaded = await getAgent('red_team', dir);
    expect(loaded?.instructions).toBe('Attack the single weakest assumption.');
    expect(loaded?.memory).toContain('multi-tenant isolation');

    const turn = await resolveAgentTurn('red_team', 'Review our plan', dir);
    expect(turn.speakerAgentId).toBe('red_team');
    expect(turn.modelMessage).toContain('Attack the single weakest assumption.');
    expect(turn.modelMessage).toContain('multi-tenant isolation');

    const hostTurn = await resolveAgentTurn('host', 'Hello', dir);
    expect(hostTurn.speakerAgentId).toBeNull();
    expect(hostTurn.modelMessage).toBe('Hello');

    await expect(deleteAgent('host', dir)).rejects.toThrow(/Cannot delete/);
    await deleteAgent('red_team', dir);
    expect(await getAgent('red_team', dir)).toBeNull();
  });
});
