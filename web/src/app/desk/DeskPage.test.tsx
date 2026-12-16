// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '../ui/Toast';
import { DeskPage } from './DeskPage';

const { listSpaceDeskItems, updateAssistantConversation } = vi.hoisted(() => ({
  listSpaceDeskItems: vi.fn(),
  updateAssistantConversation: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    listSpaceDeskItems,
    updateAssistantConversation,
  },
}));

function renderDesk() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/s/orbia/desk']}>
          <Routes>
            <Route path="/s/:space/desk" element={<DeskPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('DeskPage', () => {
  afterEach(() => {
    cleanup();
    listSpaceDeskItems.mockReset();
    updateAssistantConversation.mockReset();
  });

  it('groups threads into Needs You, To Review, Running and keeps Done collapsed until expanded', async () => {
    const now = new Date().toISOString();
    listSpaceDeskItems.mockResolvedValue({
      items: [
        { conversationId: 'c1', title: 'Clarify pricing', model: 'auto', spaceSlug: 'orbia', kind: 'discussion', deskStatus: 'needs_you', linkedPageIds: [], createdAt: now, updatedAt: now },
        { conversationId: 'c2', title: 'Review PR #5', model: 'auto', spaceSlug: 'orbia', kind: 'session', deskStatus: 'to_review', linkedPageIds: ['p1'], createdAt: now, updatedAt: now },
        { conversationId: 'c3', title: 'Finished spec', model: 'auto', spaceSlug: 'orbia', kind: 'discussion', deskStatus: 'done', linkedPageIds: [], createdAt: now, updatedAt: now },
      ],
    });

    renderDesk();

    await waitFor(() => expect(screen.getByText('Clarify pricing')).toBeTruthy());
    expect(screen.getByText('Review PR #5')).toBeTruthy();
    // Done column starts collapsed so completed items do not clutter the desk.
    expect(screen.queryByText('Finished spec')).toBeNull();

    fireEvent.click(screen.getByTitle('Expand Done'));
    await waitFor(() => expect(screen.getByText('Finished spec')).toBeTruthy());
  });
});
