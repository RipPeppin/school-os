use laravel::auth::Authenticated;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::{ClassSection, Enrolment, Person};

pub async fn show(
    Params(class_id): Params<i64>,
    Authenticated(teacher): Authenticated<Person>,
) -> laravel::Result<Json<Value>> {
    // 404, not 403, so another school cannot learn the class exists.
    let class = ClassSection::query()
        .filter(ClassSection::id.eq(class_id))
        .filter(ClassSection::school_id.eq(teacher.school_id))
        .filter(ClassSection::teacher_id.eq(teacher.id))
        .first_or_fail()
        .await?;

    let enrolled = Enrolment::query()
        .filter(Enrolment::class_section_id.eq(class.id))
        .select_column(Enrolment::student_id);

    let students = Person::query()
        .filter(Person::school_id.eq(teacher.school_id))
        .filter(Person::id.is_in(enrolled))
        .order_by(Person::name)
        .get()
        .await?;

    Ok(Json(json!({ "class": class, "students": students })))
}
