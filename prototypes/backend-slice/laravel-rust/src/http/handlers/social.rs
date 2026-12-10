use laravel::auth::Auth;
use laravel::auth::social::{self, Provider};
use laravel::model::update;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::Person;

pub async fn redirect(Params(provider): Params<Provider>) -> laravel::Result<Redirect> {
    social::redirect(provider)
}

// People are provisioned by their school, so sign-in only links to an existing person, never creates one.
pub async fn callback(
    Params(provider): Params<Provider>,
    auth: Auth<Person>,
) -> laravel::Result<Json<Value>> {
    let profile = social::user(provider).await?;

    let mut person = match Person::first_where(
        Person::provider.eq(&profile.provider) & Person::provider_id.eq(&profile.id),
    )
    .await?
    {
        Some(person) => person,
        None => {
            let Some(email) = profile.verified_email() else {
                return Err(laravel::abort(403));
            };
            let Some(person) = Person::first_where(Person::email.eq(email)).await? else {
                return Err(laravel::abort(403));
            };
            person
        }
    };

    if person.provider.is_none() {
        update!(person { provider: &profile.provider, provider_id: &profile.id }).await?;
    }

    auth.login(&person).await?;

    Ok(Json(json!({ "signed_in": person.id })))
}
