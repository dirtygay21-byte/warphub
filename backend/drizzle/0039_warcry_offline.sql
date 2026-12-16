CREATE TABLE "warcry_offline_keys" (
  "hash" text PRIMARY KEY,
  "owner" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "pairing" boolean NOT NULL,
  "expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "warcry_offline_versions" (
  "owner" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "version" text NOT NULL,
  "parent" text,
  "roster_id" text NOT NULL,
  "payload" text NOT NULL,
  PRIMARY KEY ("owner","version")
);
--> statement-breakpoint
CREATE INDEX "warcry_parent_idx" ON "warcry_offline_versions" ("owner","parent");
