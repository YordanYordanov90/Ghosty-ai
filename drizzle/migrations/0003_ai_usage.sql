CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"run_id" text,
	"reserved_at" timestamp with time zone NOT NULL,
	"active_until" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_usage_run_id_unique" UNIQUE("run_id")
);
--> statement-breakpoint
CREATE INDEX "ai_usage_user_reserved_idx" ON "ai_usage" USING btree ("user_id","reserved_at");--> statement-breakpoint
CREATE INDEX "ai_usage_user_active_idx" ON "ai_usage" USING btree ("user_id","active_until");--> statement-breakpoint
CREATE INDEX "ai_usage_project_active_idx" ON "ai_usage" USING btree ("project_id","active_until");