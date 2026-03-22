package web

import "embed"

//go:embed index.html app.js style.css dashboard/dist
var FS embed.FS
