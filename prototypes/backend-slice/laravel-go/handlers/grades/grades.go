package grades

import (
	"context"
	"fmt"
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/queue"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/jobs"
	"app/models"
)

type SaveGrade struct {
	Score *int `json:"score"`
}

func (f *SaveGrade) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Score, rule.Required, rule.Min(0)),
	)
}

// Update upserts one student's grade on one assignment:
// PUT /assignments/{assignment}/grades/{student} {"score": 7}
func Update(r *web.Request) *web.Response {
	me := models.CurrentPerson(r)
	assignment, err := model.FromRoute[models.Assignment](r, "assignment")
	if err != nil {
		return web.Fail(err)
	}
	student, err := model.FromRoute[models.Person](r, "student")
	if err != nil {
		return web.Fail(err)
	}
	if assignment.SchoolID != me.SchoolID || student.SchoolID != me.SchoolID {
		return web.Abort(http.StatusNotFound)
	}
	class, err := model.Find[models.ClassSection](r, assignment.ClassSectionID)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, models.TeachClass(&class)); err != nil {
		return web.Fail(err)
	}
	enrolled, err := model.Query[models.Enrolment]().
		WhereEq("class_section_id", class.ID).WhereEq("student_id", student.ID).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if !enrolled {
		return web.Abort(http.StatusNotFound)
	}

	form, err := r.Validate[SaveGrade]()
	if err != nil {
		return web.Fail(err)
	}
	if *form.Score > assignment.MaxPoints {
		return web.Invalid("score", fmt.Sprintf("The score may not be greater than %d.", assignment.MaxPoints))
	}

	var grade models.Grade
	err = db.Transaction(r, func(ctx context.Context) error {
		grade, _, err = model.UpdateOrCreate[models.Grade](ctx,
			db.Values{"assignment_id": assignment.ID, "student_id": student.ID},
			db.Values{"school_id": me.SchoolID, "score": *form.Score},
		)
		if err != nil {
			return err
		}
		// Pushed only after the transaction commits.
		_, err = queue.Dispatch(ctx, jobs.GradePosted{GradeID: grade.ID})
		return err
	})
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(grade)
}
