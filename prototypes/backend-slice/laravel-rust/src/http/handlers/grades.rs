use laravel::auth::Authenticated;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::jobs::GradePosted;
use crate::models::{Assignment, ClassSection, Enrolment, Grade, Person};

#[laravel::input]
#[validate(authenticated)]
pub struct SaveGrade {
    #[validate(required)]
    pub assignment_id: i64,
    #[validate(required)]
    pub student_id: i64,
    #[validate(required, min_value(0))]
    pub score: i32,
}

pub async fn update(
    Authenticated(teacher): Authenticated<Person>,
    Valid(form): Valid<SaveGrade>,
) -> laravel::Result<Json<Grade>> {
    let assignment = Assignment::query()
        .filter(Assignment::id.eq(form.assignment_id))
        .filter(Assignment::school_id.eq(teacher.school_id))
        .first_or_fail()
        .await?;

    let teaches = ClassSection::query()
        .filter(ClassSection::id.eq(assignment.class_section_id))
        .filter(ClassSection::teacher_id.eq(teacher.id))
        .exists()
        .await?;
    laravel::abort_unless(teaches, 404)?;

    let enrolled = Enrolment::query()
        .filter(Enrolment::class_section_id.eq(assignment.class_section_id))
        .filter(Enrolment::student_id.eq(form.student_id))
        .exists()
        .await?;
    if !enrolled {
        invalid!(student_id => "The student is not enrolled in this class.");
    }

    if form.score > assignment.max_points {
        invalid!(score => format!("The score may not be greater than {}.", assignment.max_points));
    }

    let grade = Grade::update_or_create(
        Grade::assignment_id.eq(assignment.id) & Grade::student_id.eq(form.student_id),
        create!(Grade { school_id: teacher.school_id, score: form.score, .. }),
    )
    .await?;

    GradePosted { grade: grade.clone() }.dispatch().await?;

    Ok(Json(grade))
}
