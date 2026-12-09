package jobs

import (
	"context"

	"go.laravel.com/model"

	"app/models"
)

var All = []any{GradePosted{}}

// GradePosted tells the student a grade was posted.
type GradePosted struct {
	GradeID int64
}

func (j GradePosted) Handle(ctx context.Context) error {
	grade, err := model.Find[models.Grade](ctx, j.GradeID)
	if err != nil {
		return err
	}
	return model.Create(ctx, &models.Notification{
		SchoolID: grade.SchoolID,
		PersonID: grade.StudentID,
		Message:  "grade posted",
	})
}
