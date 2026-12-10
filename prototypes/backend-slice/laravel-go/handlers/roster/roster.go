package roster

import (
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

// Index lists the students enrolled in a class the signed-in teacher teaches.
func Index(r *web.Request) *web.Response {
	me := models.CurrentPerson(r)
	class, err := model.FromRoute[models.ClassSection](r, "class")
	if err != nil {
		return web.Fail(err)
	}
	// Another school's class is reported as missing, not forbidden.
	if class.SchoolID != me.SchoolID {
		return web.Abort(http.StatusNotFound)
	}
	if err := auth.Authorize(r, models.TeachClass(&class)); err != nil {
		return web.Fail(err)
	}
	students, err := model.Related[models.Person](&class, "students").OrderBy("name").Get(r)
	if err != nil {
		return web.Fail(err)
	}
	return web.JSON(map[string]any{"class": class, "students": students})
}
