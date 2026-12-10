package seeders

import (
	"context"
	"fmt"

	laravel "go.laravel.com"
	"go.laravel.com/model"

	"app/models"
)

var All = []laravel.Seeder{
	{Name: "database", Run: database, WithoutEvents: true},
}

// Fake data only: two schools, each with 1 teacher, 1 class, 5 students, 2 assignments.
// Emails are teacher@a.test, student3@b.test, and so on.
func database(ctx context.Context) error {
	for _, key := range []string{"a", "b"} {
		school := models.School{Name: "Fake School " + key}
		if err := model.Create(ctx, &school); err != nil {
			return err
		}
		teacher := models.Person{SchoolID: school.ID, Role: models.RoleTeacher, Name: "Teacher " + key, Email: "teacher@" + key + ".test"}
		if err := model.Create(ctx, &teacher); err != nil {
			return err
		}
		class := models.ClassSection{SchoolID: school.ID, TeacherID: teacher.ID, Name: "Maths " + key}
		if err := model.Create(ctx, &class); err != nil {
			return err
		}
		for i := 1; i <= 5; i++ {
			student := models.Person{SchoolID: school.ID, Role: models.RoleStudent, Name: fmt.Sprintf("Student %d%s", i, key), Email: fmt.Sprintf("student%d@%s.test", i, key)}
			if err := model.Create(ctx, &student); err != nil {
				return err
			}
			if err := model.Create(ctx, &models.Enrolment{SchoolID: school.ID, ClassSectionID: class.ID, StudentID: student.ID}); err != nil {
				return err
			}
		}
		for i, max := range []int{10, 100} {
			a := models.Assignment{SchoolID: school.ID, ClassSectionID: class.ID, Title: fmt.Sprintf("Assignment %d", i+1), MaxPoints: max}
			if err := model.Create(ctx, &a); err != nil {
				return err
			}
		}
	}
	return nil
}
