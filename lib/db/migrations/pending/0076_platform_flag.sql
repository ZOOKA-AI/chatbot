-- 0076: one place to hold a platform-wide switch.
--
-- The command center needs an emergency stop that actually stops something. Until now there was
-- nowhere to record "the platform is paused", so the button had nothing to write and nothing to
-- read; the only alternative was a boolean in code, which needs a deploy to flip during an incident.
--
-- One narrow table: key, value, who changed it, when. No customer data, no secrets.
-- Idempotent. Reverse: 0076_platform_flag.down.sql (drops the table and its rows).
CREATE TABLE IF NOT EXISTS "PlatformFlag" (
  "key" varchar(64) PRIMARY KEY NOT NULL,
  "value" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "note" text,
  "updatedBy" uuid REFERENCES "User"("id") ON DELETE SET NULL,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

-- Every admin write is audited; this index keeps the newest-first read cheap as the log grows.
CREATE INDEX IF NOT EXISTS "PlatformFlag_updatedAt_idx" ON "PlatformFlag" ("updatedAt");
