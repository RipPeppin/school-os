use laravel::auth::social::Provider;
use laravel::auth::{Authenticatable, RememberToken};
use laravel::hash::PasswordHash;
use laravel::model::model;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct School {
    pub id: i64,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Teacher,
    Student,
}

#[model(table = "people")]
#[derive(Authenticatable)]
pub struct Person {
    pub id: i64,
    pub school_id: i64,
    pub name: String,
    pub email: String,
    pub role: Role,
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[serde(skip)]
    pub provider: Option<Provider>,
    #[serde(skip)]
    pub provider_id: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct ClassSection {
    pub id: i64,
    pub school_id: i64,
    pub teacher_id: i64,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Enrolment {
    pub id: i64,
    pub school_id: i64,
    pub class_section_id: i64,
    pub student_id: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Assignment {
    pub id: i64,
    pub school_id: i64,
    pub class_section_id: i64,
    pub title: String,
    pub max_points: i32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Grade {
    pub id: i64,
    pub school_id: i64,
    pub assignment_id: i64,
    pub student_id: i64,
    pub score: i32,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Notification {
    pub id: i64,
    pub school_id: i64,
    pub person_id: i64,
    pub message: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
