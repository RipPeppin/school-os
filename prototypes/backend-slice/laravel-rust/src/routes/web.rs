use laravel::auth::Authenticate;
use laravel::prelude::*;

use crate::http::handlers::{grades, roster, social};

pub fn routes(route: &mut Router) {
    route.get("/auth/{provider}/redirect", social::redirect);
    route.get("/auth/{provider}/callback", social::callback);

    route.middleware(Authenticate).group(|route| {
        route.get("/classes/{class}/roster", roster::show);
        route.put("/grades", grades::update);
    });

    route.fallback(async || laravel::abort(404));
}
