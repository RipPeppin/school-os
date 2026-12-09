use laravel::db::seeder;
use laravel::model::create;

use crate::models::{Assignment, ClassSection, Enrolment, Person, Role, School};

// Fake data only: two schools, each with one teacher, one class, five students and two assignments.
#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    for key in ["a", "b"] {
        let school = create!(School { name: format!("Fake School {}", key.to_uppercase()) }).await?;

        let teacher = create!(Person {
            school_id: school.id,
            name: format!("Teacher {key}"),
            email: format!("teacher.{key}@example.test"),
            role: Role::Teacher,
        })
        .await?;

        let class = create!(ClassSection {
            school_id: school.id,
            teacher_id: teacher.id,
            name: format!("Class {key}"),
        })
        .await?;

        for n in 1..=5 {
            let student = create!(Person {
                school_id: school.id,
                name: format!("Student {key}{n}"),
                email: format!("student.{key}{n}@example.test"),
                role: Role::Student,
            })
            .await?;

            create!(Enrolment {
                school_id: school.id,
                class_section_id: class.id,
                student_id: student.id,
            })
            .await?;
        }

        for title in ["Quiz 1", "Essay 1"] {
            create!(Assignment {
                school_id: school.id,
                class_section_id: class.id,
                title,
                max_points: 100,
            })
            .await?;
        }
    }

    Ok(())
}
