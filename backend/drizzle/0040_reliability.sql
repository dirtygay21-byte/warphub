CREATE TABLE IF NOT EXISTS booking_operations (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key uuid NOT NULL,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  joined boolean NOT NULL,
  PRIMARY KEY (user_id, key)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS roster_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  system text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS shares_by_owner ON roster_shares(user_id, expires_at);
--> statement-breakpoint
ALTER TABLE tournament_games ADD COLUMN IF NOT EXISTS score_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS proposed_by uuid,
  ADD COLUMN IF NOT EXISTS proposed_a integer,
  ADD COLUMN IF NOT EXISTS proposed_b integer,
  ADD COLUMN IF NOT EXISTS disputed boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE booking_waitlist ADD COLUMN IF NOT EXISTS party_size integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS earliest_hour integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS offered_at timestamptz,
  ADD COLUMN IF NOT EXISTS offer_table integer,
  ADD COLUMN IF NOT EXISTS offer_seats integer,
  ADD COLUMN IF NOT EXISTS offer_start timestamptz,
  ADD COLUMN IF NOT EXISTS offer_end timestamptz,
  ADD COLUMN IF NOT EXISTS offer_until timestamptz,
  ADD COLUMN IF NOT EXISTS delivery varchar(16);
--> statement-breakpoint
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS waitlist_id uuid;
