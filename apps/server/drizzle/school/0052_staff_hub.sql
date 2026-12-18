CREATE TABLE "hub_alert" (
	"message_id" text NOT NULL,
	"person_id" text NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "hub_alert_person_id_message_id_pk" PRIMARY KEY("person_id","message_id")
);
--> statement-breakpoint
CREATE TABLE "hub_audit" (
	"seq" serial PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"at" text NOT NULL,
	"target" text NOT NULL,
	"action" text NOT NULL,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "hub_ballot" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"choices" integer[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_channel" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"owner" text,
	"settings" jsonb NOT NULL,
	"joined" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_mark" (
	"message_id" text NOT NULL,
	"person_id" text NOT NULL,
	"reactions" text[] DEFAULT '{}' NOT NULL,
	"saved" boolean DEFAULT false NOT NULL,
	"reminder" text,
	CONSTRAINT "hub_mark_message_id_person_id_pk" PRIMARY KEY("message_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "hub_message" (
	"seq" serial PRIMARY KEY NOT NULL,
	"id" text NOT NULL,
	"topic_id" text NOT NULL,
	"author_id" text NOT NULL,
	"sender_id" text NOT NULL,
	"client_id" text NOT NULL,
	"body" text NOT NULL,
	"sent_at" text NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quote" jsonb,
	"forwarded_from" text,
	"mentions" text[] DEFAULT '{}' NOT NULL,
	"everyone" boolean DEFAULT false NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"edited_at" text,
	"deleted" boolean DEFAULT false NOT NULL,
	"held" boolean DEFAULT false NOT NULL,
	"poll" jsonb,
	"closed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "hub_message_id_unique" UNIQUE("id"),
	CONSTRAINT "hub_message_sender_id_client_id_unique" UNIQUE("sender_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "hub_policy" (
	"school_id" text PRIMARY KEY NOT NULL,
	"policy" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_profile" (
	"person_id" text PRIMARY KEY NOT NULL,
	"preferences" jsonb,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_report" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"reporter" text NOT NULL,
	"evidence" jsonb,
	"reported_at" text NOT NULL,
	"reason" text NOT NULL,
	"reviewed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_resolution" (
	"id" serial PRIMARY KEY NOT NULL,
	"topic_id" text NOT NULL,
	"resolved_at" text NOT NULL,
	"resolved_by" text,
	"summary" text,
	"reopened_by" text NOT NULL,
	"reopened_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_revision" (
	"seq" serial PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"body" text NOT NULL,
	"at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hub_scheduled" (
	"person_id" text NOT NULL,
	"client_id" text NOT NULL,
	"at" text NOT NULL,
	"send" jsonb,
	"failed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "hub_scheduled_person_id_client_id_pk" PRIMARY KEY("person_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "hub_state" (
	"person_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"read_seq" integer DEFAULT 0 NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	"following" boolean DEFAULT false NOT NULL,
	CONSTRAINT "hub_state_person_id_topic_id_pk" PRIMARY KEY("person_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "hub_topic" (
	"id" text PRIMARY KEY NOT NULL,
	"school_id" text NOT NULL,
	"channel_id" text,
	"participants" text[] DEFAULT '{}' NOT NULL,
	"direct_key" text,
	"title" text NOT NULL,
	"title_source" text,
	"created_by" text NOT NULL,
	"created_at" text NOT NULL,
	"opened" serial NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"last_at" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"resolved_at" text,
	"resolved_by" text,
	"summary" text,
	"closes_at" text,
	"merged_into" text,
	"related" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "hub_topic_direct_key_unique" UNIQUE("direct_key"),
	CONSTRAINT "hub_destination" CHECK (("hub_topic"."channel_id" is null) = (cardinality("hub_topic"."participants") > 0))
);
--> statement-breakpoint
CREATE TABLE "hub_upload" (
	"key" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"type" text NOT NULL,
	"at" text NOT NULL,
	"message_id" text
);
--> statement-breakpoint
CREATE TABLE "hub_voter" (
	"message_id" text NOT NULL,
	"person_id" text NOT NULL,
	"ballot_id" text NOT NULL,
	CONSTRAINT "hub_voter_message_id_person_id_pk" PRIMARY KEY("message_id","person_id"),
	CONSTRAINT "hub_voter_ballot_id_unique" UNIQUE("ballot_id")
);
--> statement-breakpoint
ALTER TABLE "hub_alert" ADD CONSTRAINT "hub_alert_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_alert" ADD CONSTRAINT "hub_alert_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_audit" ADD CONSTRAINT "hub_audit_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_audit" ADD CONSTRAINT "hub_audit_actor_id_person_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_ballot" ADD CONSTRAINT "hub_ballot_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_channel" ADD CONSTRAINT "hub_channel_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_channel" ADD CONSTRAINT "hub_channel_owner_person_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_mark" ADD CONSTRAINT "hub_mark_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_mark" ADD CONSTRAINT "hub_mark_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_message" ADD CONSTRAINT "hub_message_topic_id_hub_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."hub_topic"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_message" ADD CONSTRAINT "hub_message_author_id_person_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_message" ADD CONSTRAINT "hub_message_sender_id_person_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_policy" ADD CONSTRAINT "hub_policy_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_profile" ADD CONSTRAINT "hub_profile_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_report" ADD CONSTRAINT "hub_report_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_report" ADD CONSTRAINT "hub_report_reporter_person_id_fk" FOREIGN KEY ("reporter") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_resolution" ADD CONSTRAINT "hub_resolution_topic_id_hub_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."hub_topic"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_resolution" ADD CONSTRAINT "hub_resolution_resolved_by_person_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_resolution" ADD CONSTRAINT "hub_resolution_reopened_by_person_id_fk" FOREIGN KEY ("reopened_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_revision" ADD CONSTRAINT "hub_revision_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_scheduled" ADD CONSTRAINT "hub_scheduled_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_state" ADD CONSTRAINT "hub_state_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_state" ADD CONSTRAINT "hub_state_topic_id_hub_topic_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."hub_topic"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_topic" ADD CONSTRAINT "hub_topic_school_id_school_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."school"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_topic" ADD CONSTRAINT "hub_topic_created_by_person_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_topic" ADD CONSTRAINT "hub_topic_resolved_by_person_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_upload" ADD CONSTRAINT "hub_upload_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_upload" ADD CONSTRAINT "hub_upload_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_voter" ADD CONSTRAINT "hub_voter_message_id_hub_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."hub_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_voter" ADD CONSTRAINT "hub_voter_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_voter" ADD CONSTRAINT "hub_voter_ballot_id_hub_ballot_id_fk" FOREIGN KEY ("ballot_id") REFERENCES "public"."hub_ballot"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hub_audit_target_seq_index" ON "hub_audit" USING btree ("target","seq");--> statement-breakpoint
CREATE INDEX "hub_ballot_message_id_index" ON "hub_ballot" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "hub_mark_person_id_saved_index" ON "hub_mark" USING btree ("person_id","saved");--> statement-breakpoint
CREATE INDEX "hub_mark_person_id_reminder_index" ON "hub_mark" USING btree ("person_id","reminder");--> statement-breakpoint
CREATE INDEX "hub_message_topic_id_seq_index" ON "hub_message" USING btree ("topic_id","seq");--> statement-breakpoint
CREATE INDEX "hub_message_topic_id_sent_at_index" ON "hub_message" USING btree ("topic_id","sent_at");--> statement-breakpoint
CREATE INDEX "hub_message_author_id_seq_index" ON "hub_message" USING btree ("author_id","seq");--> statement-breakpoint
CREATE INDEX "hub_message_mentions_index" ON "hub_message" USING gin ("mentions");--> statement-breakpoint
CREATE INDEX "hub_message_media" ON "hub_message" USING btree ("seq") WHERE jsonb_array_length("hub_message"."files")>0 or "hub_message"."poll" is not null;--> statement-breakpoint
CREATE INDEX "hub_message_text" ON "hub_message" USING gin (to_tsvector('simple', translate("body", 'أإآٱىيـًٌٍَُِّْ', 'اااايي')));--> statement-breakpoint
CREATE INDEX "hub_report_message_id_index" ON "hub_report" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "hub_report_reported_at_id_index" ON "hub_report" USING btree ("reported_at","id");--> statement-breakpoint
CREATE INDEX "hub_resolution_topic_id_id_index" ON "hub_resolution" USING btree ("topic_id","id");--> statement-breakpoint
CREATE INDEX "hub_revision_message_id_index" ON "hub_revision" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "hub_scheduled_at_index" ON "hub_scheduled" USING btree ("at") WHERE "hub_scheduled"."send" is not null and not "hub_scheduled"."failed";--> statement-breakpoint
CREATE INDEX "hub_state_topic_id_index" ON "hub_state" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "hub_topic_channel_id_last_seq_index" ON "hub_topic" USING btree ("channel_id","last_seq");--> statement-breakpoint
CREATE INDEX "hub_topic_participants_index" ON "hub_topic" USING gin ("participants");--> statement-breakpoint
CREATE INDEX "hub_topic_last_seq_index" ON "hub_topic" USING btree ("last_seq");
