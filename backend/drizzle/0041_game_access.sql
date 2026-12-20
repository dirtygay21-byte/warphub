ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS master_code varchar(8) UNIQUE,
  ADD COLUMN IF NOT EXISTS master_until timestamptz,
  ADD COLUMN IF NOT EXISTS master_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS master_approvals integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS master_choices jsonb,
  ADD COLUMN IF NOT EXISTS master_side varchar(2) NOT NULL DEFAULT 'p1',
  ADD COLUMN IF NOT EXISTS lineups jsonb;
--> statement-breakpoint
ALTER TABLE roster_shares ADD COLUMN IF NOT EXISTS roster_code text;
