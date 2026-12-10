use laravel::auth::Auth;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::Person;

pub async fn store(Params(id): Params<i64>, auth: Auth<Person>) -> laravel::Result<Json<Value>> {
    let person = Person::find_or_fail(id).await?;

    auth.login(&person).await?;

    Ok(Json(json!({ "signed_in": person.id })))
}
