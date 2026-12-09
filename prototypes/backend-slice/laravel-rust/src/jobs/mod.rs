use laravel::model::create;
use laravel::queue::{Queueable, job};

use crate::models::{Grade, Notification};

#[derive(Queueable)]
pub struct GradePosted {
    pub grade: Grade,
}

#[job]
impl GradePosted {
    pub async fn handle(self) -> laravel::Result<()> {
        create!(Notification {
            school_id: self.grade.school_id,
            person_id: self.grade.student_id,
            message: "grade posted",
        })
        .await?;

        Ok(())
    }
}
