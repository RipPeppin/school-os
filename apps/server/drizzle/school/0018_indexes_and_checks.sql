ALTER TABLE "attendance_mark" ADD CONSTRAINT "attendance_mark_from_section_id_section_id_fk" FOREIGN KEY ("from_section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entry_at_index" ON "audit_entry" USING btree ("at");--> statement-breakpoint
CREATE INDEX "audit_entry_action_at_index" ON "audit_entry" USING btree ("action","at");--> statement-breakpoint
CREATE INDEX "auth_account_user_id_index" ON "auth_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_session_user_id_expires_at_index" ON "auth_session" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "auth_verification_identifier_index" ON "auth_verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "category_section_id_index" ON "category" USING btree ("section_id");--> statement-breakpoint
CREATE INDEX "idempotent_request_at_index" ON "idempotent_request" USING btree ("at");--> statement-breakpoint
CREATE INDEX "line_item_section_id_grading_period_id_index" ON "line_item" USING btree ("section_id","grading_period_id");--> statement-breakpoint
CREATE INDEX "push_subscription_person_id_index" ON "push_subscription" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_dates" CHECK ("calendar_event"."starts_at" <= "calendar_event"."ends_at");--> statement-breakpoint
ALTER TABLE "cover_grant" ADD CONSTRAINT "cover_grant_dates" CHECK ("cover_grant"."starts_on" <= "cover_grant"."ends_on");--> statement-breakpoint
ALTER TABLE "grading_period" ADD CONSTRAINT "grading_period_dates" CHECK ("grading_period"."starts_on" <= "grading_period"."ends_on");--> statement-breakpoint
ALTER TABLE "line_item" ADD CONSTRAINT "line_item_points_positive" CHECK ("line_item"."points_possible" > 0);--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_has_role" CHECK (cardinality("person"."roles") > 0);--> statement-breakpoint
ALTER TABLE "result" ADD CONSTRAINT "result_score_not_negative" CHECK ("result"."score" is null or "result"."score" >= 0);--> statement-breakpoint
ALTER TABLE "section_member" ADD CONSTRAINT "section_member_dates" CHECK ("section_member"."starts_on" is null or "section_member"."ends_on" is null or "section_member"."starts_on" <= "section_member"."ends_on");