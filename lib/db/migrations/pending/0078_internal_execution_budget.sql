-- Finance-only admission for internal product runs; money is stored in USD micro-units.
CREATE TABLE IF NOT EXISTS public."InternalExecutionBudget" (
  "operationId" uuid PRIMARY KEY,
  "month" date NOT NULL,
  "service" text NOT NULL CHECK ("service" IN ('computer', 'live')),
  "maxDurationMs" integer NOT NULL CHECK ("maxDurationMs" BETWEEN 1 AND 3600000),
  "reservedMicros" bigint NOT NULL CHECK ("reservedMicros" BETWEEN 1 AND 50000000),
  "actualMicros" bigint CHECK ("actualMicros" BETWEEN 0 AND "reservedMicros"),
  "dispatchStartedAt" timestamptz
);
CREATE INDEX IF NOT EXISTS "InternalExecutionBudget_month_idx"
  ON public."InternalExecutionBudget" ("month");
ALTER TABLE public."InternalExecutionBudget" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."InternalExecutionBudget" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public."InternalExecutionBudget" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON public."InternalExecutionBudget" FROM authenticated;
  END IF;
END $$;
