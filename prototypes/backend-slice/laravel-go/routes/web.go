package routes

import (
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/middleware"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers/grades"
	"app/handlers/roster"
	"app/handlers/sessions"
)

func Web(route *routing.Router, cfg *config.Config) {
	route.Get("/auth/google/redirect", sessions.GoogleRedirect)
	route.Get("/auth/google/callback", sessions.GoogleCallback)

	if cfg.App.Env == config.Local || cfg.App.Env == config.Testing {
		route.Post("/dev/login", sessions.DevStore).Without(middleware.ValidateCSRFToken{})
	}

	route.Middleware(auth.Authenticate{}).Group(func(route *routing.Router) {
		route.Get("/me", sessions.Me)
		route.Get("/classes/{class}/roster", roster.Index)
		route.Put("/assignments/{assignment}/grades/{student}", grades.Update)
	})

	route.Fallback(func(*web.Request) *web.Response {
		return web.Abort(http.StatusNotFound)
	})
}
