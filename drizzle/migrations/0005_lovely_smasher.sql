ALTER TABLE "ai_usage" ADD COLUMN "started_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "ai_usage" SET "started_at" = "reserved_at" WHERE "run_id" IS NOT NULL;
