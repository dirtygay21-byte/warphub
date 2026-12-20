ALTER TABLE game_sessions
  ADD COLUMN IF NOT EXISTS booking_a uuid,
  ADD COLUMN IF NOT EXISTS booking_b uuid,
  ADD COLUMN IF NOT EXISTS booking_system varchar(12),
  ADD COLUMN IF NOT EXISTS revoked boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS game_sessions_booking_pair ON game_sessions(booking_a, booking_b) WHERE revoked = false;
--> statement-breakpoint
-- Invalidating the old room is atomic with a move, including admin moves.
CREATE OR REPLACE FUNCTION invalidate_booked_room() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.status <> 'confirmed' OR
     (OLD.table_id, OLD.service_id, OLD.user_id, OLD.starts_at, OLD.party_size, OLD.details)
       IS DISTINCT FROM
     (NEW.table_id, NEW.service_id, NEW.user_id, NEW.starts_at, NEW.party_size, NEW.details) THEN
    UPDATE game_sessions SET revoked = true, lineups = NULL, master_code = NULL,
      master_approvals = 0, master_choices = NULL, master_user_id = NULL
      WHERE NOT revoked AND (booking_a = OLD.id OR booking_b = OLD.id);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER invalidate_booked_room AFTER DELETE OR UPDATE ON reservations
FOR EACH ROW EXECUTE FUNCTION invalidate_booked_room();
