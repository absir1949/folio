// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionGateCard } from './ActionGateCard';

afterEach(() => {
  cleanup();
});

describe('ActionGateCard', () => {
  it('renders custom agent buttons and passes the chosen action and note on click', () => {
    const onResolve = vi.fn();
    const onOpenPage = vi.fn();

    render(
      <ActionGateCard
        gate={{
          id: 'gate-1',
          conversationId: 'conv-1',
          agentId: 'x-growth',
          title: 'Approve today tweet',
          summary: 'Shipping Orbia Routines today!',
          pageId: 'artifact-123',
          actions: [
            { id: 'approve', label: 'Approve & Post', style: 'primary' },
            { id: 'revise', label: 'Revise draft', style: 'secondary' },
          ],
          status: 'pending',
          chosenActionId: null,
          resolutionNote: null,
          webhookResult: null,
          createdAt: '2026-12-16T10:00:00Z',
          resolvedAt: null,
        }}
        onResolve={onResolve}
        onOpenPage={onOpenPage}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Open preview/i }));
    expect(onOpenPage).toHaveBeenCalledWith('artifact-123');

    fireEvent.change(screen.getByLabelText('Decision note'), { target: { value: 'Looks great!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Post' }));

    expect(onResolve).toHaveBeenCalledWith(
      'gate-1',
      expect.objectContaining({ id: 'approve', label: 'Approve & Post' }),
      'Looks great!',
    );
  });
});
