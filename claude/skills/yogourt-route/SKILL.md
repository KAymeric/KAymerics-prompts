---
name: yogourt-route
description: Create or change an HTTP route in a Yogourt project (github.com/goyourt/yogourt) - folder layout under api/, slug folders, file naming, and what a route file may contain (method handlers only, no business logic, routing.HandleRequest to bind, controllers to do the work, dairy to respond). Use whenever the user asks for a new route or endpoint in a project that depends on goyourt/yogourt.
---

# Yogourt route

## Where the route lives

- Every route is under the `api/` folder at the project root.
- The URL is the folder path: `/route/subroute` is a folder `subroute` inside a folder `route` → `api/route/subroute/`.
- A slug segment is a folder named after the slug followed by `_`: `/script/:uuid` → `api/script/uuid_/`. The value is read through a params struct (see below).
- The Go file is named after the **last folder that is not a slug**:
  - `api/route/subroute/subroute.go`
  - `api/script/uuid_/script.go` (`uuid_` is a slug, so the file takes the name of `script`)
  - `api/script/uuid_/download/download.go`
- One file per folder. Each route file is compiled as its own plugin.

## What the file contains

Always `package main`, always an empty `func main() {}`.

The only functions in the file are the handlers named after the HTTP methods: `GET`, `POST`, `PUT`, `DELETE`. Nothing else: no helper functions, no business logic. Helpers and logic belong to the controllers (`controllers/`).

- Signature: `func GET(c *yogourt.Context)`.
- On a route with a slug, the handler takes a second argument, a params struct whose fields carry a `param` tag: `func GET(c *yogourt.Context, params Params)` with `type Params struct { Uuid string \`param:"uuid"\` }`. Yogourt only accepts these two signatures.

Allowed at package level, besides the handlers:

- the `Permissions` map (method → `authorization.Public` or a permission name), when the project declares permissions per route;
- the request / response / params struct types of the route.

## Handler body, in this order

1. **Bind the input** with `routing.HandleRequest`, which responds with the error itself and returns `false` when the body does not match:

   ```go
   var req createThingRequest
   if !routing.HandleRequest(c.Gin(), &req) {
       return
   }
   ```

2. **Light input handling only**: trim, normalize, check a required field, build a filters map from the request. Anything more is a controller's job.
3. **Call the controller function(s)** that do the work.
4. **Respond with `dairy`**: `dairy.RespondSuccess`, `RespondCreated`, `RespondNoContent`, `RespondNotFound`, `RespondServiceUnavailable`, `RespondAndAbort(c.Gin(), status, message)`. Return right after any error response.

## Example

`POST /thing/:uuid/note` → `api/thing/uuid_/note/note.go`:

```go
package main

import (
	"myapp/controllers"
	"net/http"
	"strings"

	"github.com/goyourt/yogourt"
	"github.com/goyourt/yogourt/dairy"
	"github.com/goyourt/yogourt/routing"
)

var Permissions = map[string]string{
	"POST": "thing.note",
}

func main() {}

type Params struct {
	Uuid string `param:"uuid"`
}

type createNoteRequest struct {
	Text string `json:"text"`
}

func POST(c *yogourt.Context, params Params) {
	var req createNoteRequest
	if !routing.HandleRequest(c.Gin(), &req) {
		return
	}
	req.Text = strings.TrimSpace(req.Text)
	if req.Text == "" {
		dairy.RespondAndAbort(c.Gin(), http.StatusUnprocessableEntity, "text is required")
		return
	}

	note, err := controllers.CreateThingNote(params.Uuid, req.Text)
	if err != nil {
		dairy.RespondServiceUnavailable(c.Gin())
		return
	}
	dairy.RespondCreated(c.Gin(), note)
}
```

## Check

`go vet` on the route's package and on the controllers you changed, then build the plugins with the project's command (`yogourt build` / `yogourt-cli build`) when it is available.
