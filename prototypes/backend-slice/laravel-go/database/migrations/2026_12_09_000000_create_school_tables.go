package migrations

import (
	"context"

	"go.laravel.com/schema"
	"go.laravel.com/session"
)

func createSchoolTables(ctx context.Context) error {
	tables := []struct {
		name  string
		build func(*schema.Blueprint)
	}{
		{"schools", func(t *schema.Blueprint) {
			t.ID()
			t.String("name")
			t.Timestamps()
		}},
		{"people", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.String("role")
			t.String("name")
			t.String("email").Unique()
			t.String("google_id").Nullable().Unique()
			t.RememberToken()
			t.Timestamps()
			t.Index("school_id", "role")
		}},
		{"class_sections", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.ForeignID("teacher_id").References("people")
			t.String("name")
			t.Timestamps()
		}},
		{"enrolments", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.ForeignID("class_section_id").Constrained().CascadeOnDelete()
			t.ForeignID("student_id").References("people")
			t.Timestamps()
			t.Unique("class_section_id", "student_id")
		}},
		{"assignments", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.ForeignID("class_section_id").Constrained().CascadeOnDelete()
			t.String("title")
			t.Integer("max_points")
			t.Timestamps()
		}},
		{"grades", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.ForeignID("assignment_id").Constrained().CascadeOnDelete()
			t.ForeignID("student_id").References("people")
			t.Integer("score")
			t.Timestamps()
			t.Unique("assignment_id", "student_id")
		}},
		{"notifications", func(t *schema.Blueprint) {
			t.ID()
			t.ForeignID("school_id").Constrained()
			t.ForeignID("person_id").References("people")
			t.String("message")
			t.Timestamps()
		}},
	}
	for _, tb := range tables {
		if err := schema.Create(ctx, tb.name, tb.build); err != nil {
			return err
		}
	}
	return session.CreateTable(ctx)
}
