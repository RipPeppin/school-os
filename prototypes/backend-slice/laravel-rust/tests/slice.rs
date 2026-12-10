use app::jobs::GradePosted;
use app::models::{Assignment, Person};
use app::seeders;
use laravel::auth::social::{self, Provider};
use laravel::queue;
use laravel::testing::prelude::*;

async fn teacher(key: &str) -> laravel::Result<Person> {
    Ok(Person::first_where(Person::email.eq(format!("teacher.{key}@example.test")))
        .await?
        .expect("seeded teacher"))
}

async fn class_of(teacher: &Person) -> laravel::Result<i64> {
    Ok(app::models::ClassSection::first_where(app::models::ClassSection::teacher_id.eq(teacher.id))
        .await?
        .expect("seeded class")
        .id)
}

async fn first_student_and_assignment(teacher: &Person) -> laravel::Result<(Person, Assignment)> {
    let class_id = class_of(teacher).await?;
    let student = Person::first_where(
        Person::school_id.eq(teacher.school_id) & Person::email.like("student.%"),
    )
    .await?
    .expect("seeded student");
    let assignment = Assignment::first_where(Assignment::class_section_id.eq(class_id))
        .await?
        .expect("seeded assignment");
    Ok((student, assignment))
}

#[laravel::test]
async fn teacher_sees_their_class_roster(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let class_id = class_of(&teacher).await?;

    app.get(format!("/classes/{class_id}/roster"))
        .acting_as(&teacher)
        .header("accept", "application/json")
        .await
        .assert_ok()
        .assert_json_count_at("students", 5)
        .assert_json_path("students.0.name", "Student a1")
        .assert_json_missing_path("students.0.password");

    Ok(())
}

#[laravel::test]
async fn teacher_from_another_school_cannot_see_the_roster(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let class_a = class_of(&teacher("a").await?).await?;

    app.get(format!("/classes/{class_a}/roster"))
        .acting_as(&teacher("b").await?)
        .header("accept", "application/json")
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn guests_are_denied(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let class_a = class_of(&teacher("a").await?).await?;

    app.get(format!("/classes/{class_a}/roster"))
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn score_above_max_points_is_rejected(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let (student, assignment) = first_student_and_assignment(&teacher).await?;

    for score in [101, -1] {
        app.put("/grades")
            .acting_as(&teacher)
            .json(json!({ "assignment_id": assignment.id, "student_id": student.id, "score": score }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["score"]);
    }

    app.assert_database_count("grades", 0).await;

    Ok(())
}

#[laravel::test]
async fn teacher_cannot_grade_another_schools_assignment(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let (student, assignment) = first_student_and_assignment(&teacher("a").await?).await?;

    app.put("/grades")
        .acting_as(&teacher("b").await?)
        .json(json!({ "assignment_id": assignment.id, "student_id": student.id, "score": 50 }))
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn saving_a_grade_upserts_and_queues_a_notification(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let (student, assignment) = first_student_and_assignment(&teacher).await?;
    let queue = queue::fake();

    for score in [70, 85] {
        app.put("/grades")
            .acting_as(&teacher)
            .json(json!({ "assignment_id": assignment.id, "student_id": student.id, "score": score }))
            .await
            .assert_ok()
            .assert_json_path("score", score);
    }

    app.assert_database_count("grades", 1).await;
    app.assert_database_has(
        "grades",
        json!({ "assignment_id": assignment.id, "student_id": student.id, "score": 85, "school_id": teacher.school_id }),
    )
    .await;
    queue.assert_pushed_times::<GradePosted>(2);

    Ok(())
}

#[laravel::test]
async fn saving_a_grade_runs_the_job_and_writes_a_notification(app: Application) -> laravel::Result<()> {
    // No fake: tests use the sync queue connection, so the job really runs.
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let (student, assignment) = first_student_and_assignment(&teacher).await?;

    app.put("/grades")
        .acting_as(&teacher)
        .json(json!({ "assignment_id": assignment.id, "student_id": student.id, "score": 90 }))
        .await
        .assert_ok();

    app.assert_database_has(
        "notifications",
        json!({ "person_id": student.id, "school_id": student.school_id, "message": "grade posted" }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn google_sign_in_links_a_provisioned_teacher(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let class_id = class_of(&teacher).await?;
    let _social = social::fake().with(
        Provider::GOOGLE,
        social::User::fake("google-123").verified_email("teacher.a@example.test"),
    );

    let response = app.get("/auth/google/callback").await;
    response.assert_ok();

    app.get(format!("/classes/{class_id}/roster"))
        .with_cookies_from(&response)
        .header("accept", "application/json")
        .await
        .assert_ok();

    app.assert_database_has("people", json!({ "id": teacher.id, "provider_id": "google-123" }))
        .await;

    Ok(())
}

#[laravel::test]
async fn dev_login_gives_a_session(app: Application) -> laravel::Result<()> {
    app.seed(seeders::database).await;
    let teacher = teacher("a").await?;
    let class_id = class_of(&teacher).await?;

    let response = app.get(format!("/dev/login/{}", teacher.id)).await;
    response.assert_ok();

    app.get(format!("/classes/{class_id}/roster"))
        .with_cookies_from(&response)
        .header("accept", "application/json")
        .await
        .assert_ok();

    Ok(())
}
