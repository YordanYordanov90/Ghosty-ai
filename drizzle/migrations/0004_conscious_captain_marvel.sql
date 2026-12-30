ALTER TABLE "ai_usage" ADD COLUMN "request_hash" text;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;