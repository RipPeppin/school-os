// Package sessions signs people in: Google social login, plus a dev-only
// route that is registered only when APP_ENV is local or testing.
package sessions

import (
	"database/sql"
	"errors"
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/auth/social"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

func GoogleRedirect(r *web.Request) *web.Response {
	return social.Redirect(r, social.Google)
}

// GoogleCallback signs in a person the school already provisioned. It never
// creates accounts: an unknown Google account gets 403.
func GoogleCallback(r *web.Request) *web.Response {
	profile, err := social.User(r, social.Google)
	if err != nil {
		return web.Fail(err)
	}
	person, err := model.Query[models.Person]().WhereEq("google_id", profile.ID).First(r)
	if errors.Is(err, sql.ErrNoRows) {
		email := profile.VerifiedEmail()
		if email == "" {
			return web.Abort(http.StatusForbidden)
		}
		person, err = model.Query[models.Person]().WhereEq("email", email).WhereNull("google_id").First(r)
		if errors.Is(err, sql.ErrNoRows) {
			return web.Abort(http.StatusForbidden)
		}
		if err == nil {
			person.GoogleID = &profile.ID
			err = model.Save(r, &person)
		}
	}
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Login(r, &person, false); err != nil {
		return web.Fail(err)
	}
	return web.Redirect("/me")
}

type DevLogin struct {
	Email string `json:"email"`
}

// DevStore signs in by email with no credential check. Dev and tests only.
func DevStore(r *web.Request) *web.Response {
	var form DevLogin
	if err := r.BindInto(&form); err != nil {
		return web.Fail(err)
	}
	person, err := model.Query[models.Person]().WhereEq("email", form.Email).First(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Login(r, &person, false); err != nil {
		return web.Fail(err)
	}
	return web.JSON(person)
}

func Me(r *web.Request) *web.Response {
	return web.JSON(models.CurrentPerson(r))
}
