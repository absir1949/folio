import { describe, expect, it, vi } from 'vitest';
import type { ActionGate } from '../../shared/contracts.js';
import {
  buildFeishuSign,
  buildGenericSignature,
  buildNotificationPayload,
  notifyActionGateCreated,
} from './notify.js';

const sampleGate: ActionGate = {
  id: 'gate-1',
  conversationId: 'conv-1',
  agentId: 'social-ops',
  title: 'Publish daily product tweet?',
  summary: 'Draft: Building in public with Orbia.',
  pageId: null,
  status: 'pending',
  actions: [
    { id: 'approve', label: 'Approve & Post', style: 'primary' },
    { id: 'revise', label: 'Revise', style: 'secondary' },
  ],
  chosenActionId: null,
  resolutionNote: null,
  webhookResult: null,
  createdAt: '2026-12-17T01:00:00.000Z',
  resolvedAt: null,
};

describe('notifyActionGateCreated', () => {
  it('builds a signed generic JSON webhook payload', () => {
    const { body, headers } = buildNotificationPayload(sampleGate, {
      webhookUrl: 'https://hooks.example.com/orbia',
      webhookSecret: 'top-secret',
      appUrl: 'https://orbia.example.com/',
    });

    const parsed = JSON.parse(body);
    expect(parsed.event).toBe('action_gate.created');
    expect(parsed.gate.title).toBe('Publish daily product tweet?');
    expect(parsed.gate.agentId).toBe('social-ops');
    expect(parsed.deskUrl).toBe('https://orbia.example.com/');
    expect(headers['X-Orbia-Event']).toBe('action_gate.created');
    expect(headers['X-Orbia-Signature']).toBe(buildGenericSignature(body, 'top-secret'));
  });

  it('builds a Feishu interactive card payload with v2 signature', () => {
    const { body } = buildNotificationPayload(sampleGate, {
      webhookUrl: 'https://open.feishu.cn/open-apis/bot/v2/hook/test-hook-id',
      webhookSecret: 'feishu-secret',
      appUrl: 'https://orbia.example.com',
      nowSec: 1700000000,
    });

    const parsed = JSON.parse(body);
    expect(parsed.msg_type).toBe('interactive');
    expect(parsed.card.header.title.content).toBe('Needs You: Publish daily product tweet?');
    expect(parsed.timestamp).toBe('1700000000');
    expect(parsed.sign).toBe(buildFeishuSign('1700000000', 'feishu-secret'));
    expect(parsed.card.elements).toHaveLength(2);
  });

  it('is a no-op when no webhook URL is configured and swallows HTTP failures', async () => {
    const prev = process.env.ORBIA_NOTIFY_WEBHOOK_URL;
    delete process.env.ORBIA_NOTIFY_WEBHOOK_URL;
    try {
      expect(await notifyActionGateCreated(sampleGate)).toBe(false);
    } finally {
      if (prev !== undefined) process.env.ORBIA_NOTIFY_WEBHOOK_URL = prev;
    }

    const failingFetch = vi.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;
    const ok = await notifyActionGateCreated(sampleGate, {
      webhookUrl: 'https://hooks.example.com/orbia',
      fetchImpl: failingFetch,
    });
    expect(ok).toBe(false);
    expect(failingFetch).toHaveBeenCalledTimes(1);
  });
});
