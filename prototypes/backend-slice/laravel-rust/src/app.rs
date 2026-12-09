use laravel::foundation::ApplicationBuilder;
use laravel::{Application, model};

use crate::models::Person;
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<Person>>();
        })
        .with_routing(|routing, config| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .channels(routes::channels::routes)
                .health("/up");

            // Dev-only sign-in: never registered when APP_DEBUG is false.
            if config.app.debug {
                routing.web(routes::dev::routes);
            }
        })
}

pub fn create() -> Application {
    configure().create()
}
