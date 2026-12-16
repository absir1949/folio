#!/usr/bin/env node
/**
 * Lightweight Orbia <-> Lody External Agent Bridge.
 *
 * Bridges Orbia's External Agent Dispatch+Callback protocol to `lody session`:
 *   Orbia (POST /agent) -> 202 Accepted -> `lody session create/chat` -> Lody Agent calls back Orbia.
 *
 * Usage:
 *   PORT=4899 LODY_CMD="npx --no-install lody" node scripts/lody-bridge.mjs
 *
 * Optional env:
 *   LODY_EXTRA_ARGS  Extra flags passed to `lody session create` (e.g. `--agent-config codex`)
 */
import * as http from 'node:http';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT || 4899);
const LODY_CMD = process.env.LODY_CMD || 'npx --no-install lody';
const LODY_EXTRA_ARGS = (process.env.LODY_EXTRA_ARGS || '').trim().split(/\s+/).filter(Boolean);

/** Maps Orbia conversationId -> Lody sessionId so follow-up turns reuse the same Lody session. */
const sessionMap = new Map();

async function postCallback(callbackUrl, callbackToken, payload) {
  if (!callbackUrl || !callbackToken) return;
  try {
    await fetch(callbackUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${callbackToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error('[lody-bridge] callback failed:', err instanceof Error ? err.message : err);
  }
}

function buildLodyPrompt(body) {
  return [
    `[Orbia External Agent Task — ${body.agentName || body.agentId}]`,
    body.instructions ? `Role instructions:\n${body.instructions}` : '',
    body.memory ? `Agent memory:\n${body.memory}` : '',
    `User request:\n${body.message}`,
    '',
    `When you finish (or need human approval), POST JSON to:`,
    `URL: ${body.callbackUrl}`,
    `Header: Authorization: Bearer ${body.callbackToken}`,
    `Body example: {"reply":"...","actionGate":{"title":"...","summary":"...","actions":[{"id":"approve","label":"Approve","style":"primary"}]}}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function runLody(args) {
  return new Promise((resolve) => {
    const [bin, ...prefix] = LODY_CMD.split(/\s+/);
    const child = spawn(bin, [...prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, bridge: 'lody' }));
    return;
  }
  if (req.method !== 'POST' || req.url !== '/agent') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      res.writeHead(400);
      res.end('Invalid JSON');
      return;
    }

    // Immediately acknowledge so Orbia Desk stays in `Running` without blocking HTTP.
    res.writeHead(202, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ accepted: true, bridge: 'lody' }));

    const prompt = buildLodyPrompt(body);
    const existingSessionId = sessionMap.get(body.conversationId);
    const args = existingSessionId
      ? ['session', 'chat', existingSessionId, prompt]
      : ['session', 'create', ...LODY_EXTRA_ARGS, prompt];

    void runLody(args).then(async ({ code, stdout, stderr }) => {
      if (code !== 0) {
        await postCallback(body.callbackUrl, body.callbackToken, {
          reply: `Lody bridge failed (exit ${code}): ${(stderr || stdout).slice(0, 400)}`,
          deskStatus: 'needs_you',
        });
        return;
      }
      // Capture newly created session UUID if present in stdout.
      if (!existingSessionId) {
        const match = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(stdout);
        if (match) sessionMap.set(body.conversationId, match[0]);
      }
    });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[lody-bridge] listening on http://127.0.0.1:${PORT}/agent`);
});
