-- Phase 1B: Desk & wide Discussion threads with advisors and linked docs.
-- Extends ai_conversations and ai_messages in place so existing assistant
-- runs, streaming, and history stay fully compatible.

ALTER TABLE ai_conversations
  ADD COLUMN IF NOT EXISTS space_slug TEXT,
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'discussion',
  ADD COLUMN IF NOT EXISTS desk_status TEXT NOT NULL DEFAULT 'needs_you',
  ADD COLUMN IF NOT EXISTS linked_page_ids TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS ai_conversations_user_space_desk_idx
  ON ai_conversations (user_id, space_slug, desk_status, updated_at DESC);

ALTER TABLE ai_messages
  ADD COLUMN IF NOT EXISTS speaker_agent_id TEXT;
