-- Посещение (аудит 04.12.2026, B4): администратор отмечает «пришёл» / «не пришёл» после начала записи; по «не пришёл» считаются неявки игрока.
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "attendance" varchar(16);
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "attendance_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reservations_no_show_index" ON "reservations" ("user_id") WHERE "attendance" = 'no_show';
