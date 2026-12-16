-- Generic human-in-the-loop action gates ("Needs You" decision cards with
-- agent-defined buttons and optional external webhook execution).

CREATE TABLE IF NOT EXISTS ai_action_gates (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  page_id TEXT,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  chosen_action_id TEXT,
  resolution_note TEXT,
  webhook_result TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_action_gates_conversation
  ON ai_action_gates (conversation_id, created_at ASC);
