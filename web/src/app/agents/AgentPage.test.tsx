// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '../ui/Toast';
import { AgentPage } from './AgentPage';

const getAgent = vi.fn();
const updateAgent = vi.fn();
const listSpaces = vi.fn();

vi.mock('../api', () => ({
  api: {
    getAgent: (...args: unknown[]) => getAgent(...args),
    updateAgent: (...args: unknown[]) => updateAgent(...args),
    listSpaces: () => listSpaces(),
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderAgent(id = 'red_team') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/s/orbia/agents/${id}`]}>
          <Routes>
            <Route path="/s/:space/agents/:agentId" element={<AgentPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('AgentPage', () => {
  it('loads AGENT.md instructions, MEMORY.md, and saves scope/runtime updates', async () => {
    listSpaces.mockResolvedValue({
      spaces: [{ slug: 'orbia', name: 'Orbia' }, { slug: 'home', name: 'Home' }],
    });
    const detail = {
      id: 'red_team',
      name: 'Red Team',
      role: 'Adversarial critic',
      color: '#dc2626',
      description: 'Finds fatal assumptions.',
      scope: 'global',
      spaces: [],
      runtime: 'builtin',
      externalEndpoint: null,
      isDefault: false,
      instructions: 'Attack hidden assumptions.',
      memory: '# Memory\n\nWatch for scope creep.',
      updatedAt: '2026-12-16T10:00:00Z',
      recentSessions: [
        {
          conversationId: 'c1',
          title: 'Architecture review',
          spaceSlug: 'orbia',
          deskStatus: 'needs_you',
          updatedAt: '2026-12-16T10:00:00Z',
        },
      ],
    };
    getAgent.mockResolvedValue(detail);
    updateAgent.mockResolvedValue({ ...detail, runtime: 'external', scope: 'spaces', spaces: ['orbia'] });

    renderAgent('red_team');

    const instructionsArea = await screen.findByLabelText('Agent instructions');
    expect((instructionsArea as HTMLTextAreaElement).value).toBe('Attack hidden assumptions.');

    // Switch to Memory tab
    fireEvent.click(screen.getByRole('button', { name: /Memory/i }));
    const memoryArea = await screen.findByLabelText('Agent memory');
    expect((memoryArea as HTMLTextAreaElement).value).toContain('Watch for scope creep.');

    // Switch to External runtime and Spaces scope, then save
    fireEvent.click(screen.getByRole('button', { name: 'External' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(updateAgent).toHaveBeenCalledWith(
        'red_team',
        expect.objectContaining({
          scope: 'spaces',
          spaces: ['orbia'],
          runtime: 'external',
        }),
      );
    });
  });
});
