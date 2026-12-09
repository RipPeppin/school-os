use laravel::prelude::*;

use crate::http::handlers::dev_login;

pub fn routes(route: &mut Router) {
    route.get("/dev/login/{person}", dev_login::store);
}
