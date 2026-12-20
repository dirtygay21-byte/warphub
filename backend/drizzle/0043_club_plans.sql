CREATE TABLE IF NOT EXISTS club_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 guest_id uuid REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('find','again','dnd')),
 service_id integer REFERENCES services(id),
 settings jsonb NOT NULL,
 votes jsonb NOT NULL DEFAULT '{}',
 host_id uuid REFERENCES reservations(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (owner_id <> guest_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS club_plans_open ON club_plans(kind, expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS club_plans_owner ON club_plans(owner_id, expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS club_plans_guest ON club_plans(guest_id, expires_at);
