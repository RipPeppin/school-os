package models

import (
	"context"
	"strconv"
	"time"

	"go.laravel.com/auth"
)

type School struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

const (
	RoleTeacher = "teacher"
	RoleStudent = "student"
)

// Person is the signed-in identity. Accounts are provisioned by the school,
// so there is no password: sign-in is Google (or the dev-only route).
type Person struct {
	ID            int64     `json:"id"`
	SchoolID      int64     `json:"school_id"`
	Role          string    `json:"role"`
	Name          string    `json:"name"`
	Email         string    `json:"email"`
	GoogleID      *string   `json:"-"`
	RememberToken *string   `json:"-"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

func (Person) TableName() string { return "people" }

func (p Person) AuthIdentifier() string { return strconv.FormatInt(p.ID, 10) }
func (p Person) AuthPassword() string   { return "" }
func (p Person) AuthRememberToken() string {
	if p.RememberToken == nil {
		return ""
	}
	return *p.RememberToken
}

func CurrentPerson(ctx context.Context) *Person {
	return auth.User[Person](ctx)
}

type ClassSection struct {
	ID        int64     `json:"id"`
	SchoolID  int64     `json:"school_id"`
	TeacherID int64     `json:"teacher_id"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`

	Students []Person `json:"students,omitzero" model:"belongs_to_many,table=enrolments,parent_column=class_section_id,related_column=student_id"`
}

// TeachClass: the class must be in the teacher's school (else 404 before this
// runs) and taught by them.
func TeachClass(class *ClassSection) auth.Ability[Person] {
	return func(_ context.Context, p *Person) error {
		return auth.Allow(p.Role == RoleTeacher && p.SchoolID == class.SchoolID && p.ID == class.TeacherID)
	}
}

type Enrolment struct {
	ID             int64     `json:"id"`
	SchoolID       int64     `json:"school_id"`
	ClassSectionID int64     `json:"class_section_id"`
	StudentID      int64     `json:"student_id"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type Assignment struct {
	ID             int64     `json:"id"`
	SchoolID       int64     `json:"school_id"`
	ClassSectionID int64     `json:"class_section_id"`
	Title          string    `json:"title"`
	MaxPoints      int       `json:"max_points"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type Grade struct {
	ID           int64     `json:"id"`
	SchoolID     int64     `json:"school_id"`
	AssignmentID int64     `json:"assignment_id"`
	StudentID    int64     `json:"student_id"`
	Score        int       `json:"score"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type Notification struct {
	ID        int64     `json:"id"`
	SchoolID  int64     `json:"school_id"`
	PersonID  int64     `json:"person_id"`
	Message   string    `json:"message"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}
