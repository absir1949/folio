-- Unified Vault spaces: spaces backed by a subfolder inside the shared local
-- Vault Git repository (`data/vault/<slug>/`) instead of an isolated repo each.
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS vault_backed BOOLEAN NOT NULL DEFAULT FALSE;
