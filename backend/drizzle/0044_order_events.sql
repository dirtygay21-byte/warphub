CREATE TABLE IF NOT EXISTS wh_order_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id),
 title text NOT NULL, discount integer NOT NULL CHECK(discount BETWEEN 0 AND 100),
 days integer NOT NULL CHECK(days BETWEEN 1 AND 365), deadline timestamptz NOT NULL,
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS wh_orders (
 id uuid PRIMARY KEY, campaign uuid NOT NULL REFERENCES wh_order_events(id),
 player uuid NOT NULL REFERENCES users(id), items jsonb NOT NULL,
 subtotal bigint NOT NULL, total bigint NOT NULL, discount integer NOT NULL, days integer NOT NULL,
 note text NOT NULL, state text NOT NULL DEFAULT 'new', created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS wh_january_access (
 player uuid NOT NULL REFERENCES users(id), day text NOT NULL CHECK(day ~ '^2027-01-0[1-5]$'),
 PRIMARY KEY(player,day)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS wh_delivery (
 key text PRIMARY KEY, recipient bigint NOT NULL, body text NOT NULL, tries integer NOT NULL DEFAULT 0,
 next_try timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wh_orders_by_player ON wh_orders(player, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wh_delivery_pending ON wh_delivery(next_try) WHERE sent_at IS NULL;
