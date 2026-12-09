package feature_test

import (
	"fmt"
	"testing"

	"go.laravel.com/auth/social"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/model"
	"go.laravel.com/queuetest"

	"app/jobs"
	"app/models"
	"app/tests"
)

func person(t *testing.T, client *laraveltest.Client, email string) models.Person {
	t.Helper()
	p, err := model.Query[models.Person]().WhereEq("email", email).First(client.Context())
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func classOf(t *testing.T, client *laraveltest.Client, teacher models.Person) models.ClassSection {
	t.Helper()
	c, err := model.Query[models.ClassSection]().WhereEq("teacher_id", teacher.ID).First(client.Context())
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func firstAssignment(t *testing.T, client *laraveltest.Client, class models.ClassSection) models.Assignment {
	t.Helper()
	a, err := model.Query[models.Assignment]().WhereEq("class_section_id", class.ID).OrderBy("id").First(client.Context())
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func gradeURL(a models.Assignment, s models.Person) string {
	return fmt.Sprintf("/assignments/%d/grades/%d", a.ID, s.ID)
}

func TestTeacherSeesTheirRoster(t *testing.T) {
	client := tests.New(t)
	teacher := person(t, client, "teacher@a.test")
	class := classOf(t, client, teacher)

	// Sign in through the dev-only route, then use the session cookie.
	client.PostJSON("/dev/login", map[string]any{"email": "teacher@a.test"}).AssertOK()
	client.GetJSON(fmt.Sprintf("/classes/%d/roster", class.ID)).
		AssertOK().
		AssertJSONCount("students", 5).
		AssertJSONPath("students.0.name", "Student 1a")
}

func TestTeacherFromAnotherSchoolCannotSeeRoster(t *testing.T) {
	client := tests.New(t)
	classA := classOf(t, client, person(t, client, "teacher@a.test"))
	teacherB := person(t, client, "teacher@b.test")

	client.ActingAs(&teacherB).GetJSON(fmt.Sprintf("/classes/%d/roster", classA.ID)).AssertNotFound()
}

func TestStudentCannotSeeRoster(t *testing.T) {
	client := tests.New(t)
	class := classOf(t, client, person(t, client, "teacher@a.test"))
	student := person(t, client, "student1@a.test")

	client.ActingAs(&student).GetJSON(fmt.Sprintf("/classes/%d/roster", class.ID)).AssertForbidden()
}

func TestGuestsAreDenied(t *testing.T) {
	client := tests.New(t)
	class := classOf(t, client, person(t, client, "teacher@a.test"))

	client.GetJSON(fmt.Sprintf("/classes/%d/roster", class.ID)).AssertUnauthorized()
}

func TestScoreAboveMaxPointsIsRejected(t *testing.T) {
	client := tests.New(t)
	teacher := person(t, client, "teacher@a.test")
	a := firstAssignment(t, client, classOf(t, client, teacher)) // max 10
	student := person(t, client, "student1@a.test")

	client.ActingAs(&teacher).PutJSON(gradeURL(a, student), map[string]any{"score": 11}).
		AssertUnprocessable().AssertInvalid("score")
	client.ActingAs(&teacher).PutJSON(gradeURL(a, student), map[string]any{"score": -1}).
		AssertUnprocessable().AssertInvalid("score")
	client.AssertDatabaseCount("grades", 0)
}

func TestGradeIsSavedUpsertedAndQueuesNotification(t *testing.T) {
	client := tests.New(t)
	queued := queuetest.New(client)
	teacher := person(t, client, "teacher@a.test")
	a := firstAssignment(t, client, classOf(t, client, teacher))
	student := person(t, client, "student2@a.test")

	client.ActingAs(&teacher).PutJSON(gradeURL(a, student), map[string]any{"score": 7}).AssertOK()
	client.ActingAs(&teacher).PutJSON(gradeURL(a, student), map[string]any{"score": 9}).
		AssertOK().AssertJSONPath("score", 9)

	client.AssertDatabaseCount("grades", 1)
	client.AssertDatabaseHas("grades", db.Values{
		"assignment_id": a.ID, "student_id": student.ID, "school_id": teacher.SchoolID, "score": 9,
	})
	queued.AssertPushedTimes[jobs.GradePosted](2)
}

func TestTeacherCannotGradeAnotherSchoolsAssignment(t *testing.T) {
	client := tests.New(t)
	a := firstAssignment(t, client, classOf(t, client, person(t, client, "teacher@a.test")))
	student := person(t, client, "student1@a.test")
	teacherB := person(t, client, "teacher@b.test")

	client.ActingAs(&teacherB).PutJSON(gradeURL(a, student), map[string]any{"score": 5}).AssertNotFound()
	client.AssertDatabaseCount("grades", 0)
}

// Runs the real database queue and worker: the job's notification row appears.
func TestQueuedJobWritesNotification(t *testing.T) {
	client := tests.New(t, laraveltest.Queue("database"))
	teacher := person(t, client, "teacher@a.test")
	a := firstAssignment(t, client, classOf(t, client, teacher))
	student := person(t, client, "student3@a.test")

	client.ActingAs(&teacher).PutJSON(gradeURL(a, student), map[string]any{"score": 8}).AssertOK()
	client.AssertDatabaseCount("jobs", 1)
	client.AssertDatabaseMissing("notifications", db.Values{"person_id": student.ID})

	client.Command("queue:work --stop-when-empty").AssertSuccessful()

	client.AssertDatabaseCount("jobs", 0)
	client.AssertDatabaseHas("notifications", db.Values{
		"person_id": student.ID, "school_id": teacher.SchoolID, "message": "grade posted",
	})
}

func TestGoogleLoginSignsInAProvisionedPerson(t *testing.T) {
	client := tests.New(t)
	google := client.FakeSocial(social.Google, &social.Profile{
		ID: "google-fake-1", Name: "Teacher a", Email: "teacher@a.test", EmailVerified: true,
	})

	google.Get("/auth/google/callback").AssertRedirect("/me")
	client.GetJSON("/me").AssertOK().AssertJSONPath("email", "teacher@a.test")
	client.AssertDatabaseHas("people", db.Values{"email": "teacher@a.test", "google_id": "google-fake-1"})
}

func TestGoogleLoginRejectsUnknownAccounts(t *testing.T) {
	client := tests.New(t)
	google := client.FakeSocial(social.Google, &social.Profile{
		ID: "google-fake-2", Email: "stranger@example.test", EmailVerified: true,
	})

	google.Get("/auth/google/callback").AssertForbidden()
}
