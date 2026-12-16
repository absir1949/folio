/**
 * Unified Agents API (`/api/agents*`, cookie-session only).
 *
 * File-first storage lives under `data/vault/agents/<id>/` (`AGENT.md` + `MEMORY.md`).
 * Every agent has its own scope (`global` or selected `spaces`) and runtime (`builtin` or `external`).
 */
import type { FastifyInstance } from 'fastify';
import type { AgentDetail, AgentsListResponse } from '../../shared/contracts.js';
import { createAgentBodySchema, updateAgentBodySchema } from '../../shared/contracts.js';
import * as session from '../auth/session.js';
import { assertNotDemo } from '../demo.js';
import { notFound } from '../errors.js';
import { parseBody, queryString } from '../validate.js';
import * as assistantStore from '../assistant/store.js';
import * as agentStore from './store.js';

export function registerAgentRoutes(app: FastifyInstance): void {
  app.get('/api/agents', async (request) => {
    session.requireCookieAuth(request);
    const space = queryString(request.query, 'space') || undefined;
    const items = await agentStore.listAgents(space ? { space } : undefined);
    return { items } satisfies AgentsListResponse;
  });

  app.get('/api/agents/:id', async (request) => {
    session.requireCookieAuth(request);
    const user = request.authUser!;
    const { id } = request.params as { id: string };
    const agent = await agentStore.getAgent(id);
    if (!agent) throw notFound('agent');
    const recent = await assistantStore.listAgentRecentSessions(user.id, agent.id, Boolean(agent.isDefault), 15);
    return {
      ...agent,
      recentSessions: recent.map((c) => ({
        conversationId: c.id,
        title: c.title,
        spaceSlug: c.spaceSlug,
        deskStatus: c.deskStatus,
        updatedAt: c.updatedAt.toISOString(),
      })),
    } satisfies AgentDetail;
  });

  app.post('/api/agents', async (request, reply) => {
    assertNotDemo('Creating an agent');
    session.requireCookieAuth(request);
    const body = parseBody(createAgentBodySchema, request.body);
    const created = await agentStore.createAgent(body);
    reply.status(201);
    return { ...created, recentSessions: [] } satisfies AgentDetail;
  });

  app.patch('/api/agents/:id', async (request) => {
    assertNotDemo('Updating an agent');
    session.requireCookieAuth(request);
    const user = request.authUser!;
    const { id } = request.params as { id: string };
    const body = parseBody(updateAgentBodySchema, request.body);
    const updated = await agentStore.updateAgent(id, body);
    const recent = await assistantStore.listAgentRecentSessions(user.id, updated.id, Boolean(updated.isDefault), 15);
    return {
      ...updated,
      recentSessions: recent.map((c) => ({
        conversationId: c.id,
        title: c.title,
        spaceSlug: c.spaceSlug,
        deskStatus: c.deskStatus,
        updatedAt: c.updatedAt.toISOString(),
      })),
    } satisfies AgentDetail;
  });

  app.delete('/api/agents/:id', async (request, reply) => {
    assertNotDemo('Deleting an agent');
    session.requireCookieAuth(request);
    const { id } = request.params as { id: string };
    await agentStore.deleteAgent(id);
    reply.status(204);
    return null;
  });
}
