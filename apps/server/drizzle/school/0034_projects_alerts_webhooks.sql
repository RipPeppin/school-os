CREATE TABLE "alert" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"sender_id" text NOT NULL,
	"template" text NOT NULL,
	"message" text NOT NULL,
	"sent_at" text NOT NULL,
	"test" boolean NOT NULL,
	"segments" integer NOT NULL,
	"report" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"stage" text NOT NULL,
	"waiting_on" text,
	"next_step" text,
	"owner_id" text NOT NULL,
	"helper_ids" jsonb NOT NULL,
	"due_on" text,
	"links" jsonb NOT NULL,
	"comments" jsonb NOT NULL,
	"changed_at" text NOT NULL,
	"labels" jsonb NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "project_stage_position_unique" UNIQUE("stage","position"),
	CONSTRAINT "project_stage" CHECK ("project"."stage" in ('idea', 'doing', 'waiting', 'done')),
	CONSTRAINT "project_position" CHECK ("project"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "webhook_delivery" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"endpoint_id" text NOT NULL,
	"event" text NOT NULL,
	"at" text NOT NULL,
	"test" boolean NOT NULL,
	"status" text NOT NULL,
	"response_code" integer,
	"headers" jsonb NOT NULL,
	"body" text NOT NULL,
	"response" text NOT NULL,
	CONSTRAINT "webhook_delivery_status" CHECK ("webhook_delivery"."status" in ('delivered', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "webhook_endpoint" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"url" text NOT NULL,
	"events" jsonb NOT NULL,
	"paused" boolean NOT NULL,
	"allow_private" boolean NOT NULL,
	"sealed_secret" text NOT NULL,
	"secret_end" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_sender_id_person_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_owner_id_person_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_delivery" ADD CONSTRAINT "webhook_delivery_endpoint_id_webhook_endpoint_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoint"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoint" ADD CONSTRAINT "webhook_endpoint_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_test_sent_at_index" ON "alert" USING btree ("test","sent_at");--> statement-breakpoint
CREATE INDEX "webhook_delivery_at_index" ON "webhook_delivery" USING btree ("at");