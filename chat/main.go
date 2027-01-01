// Nexra Chat: a light group chat in the look of the panel's support chat.
//
// The backend is PocketBase (accounts, SQLite, files, realtime, backups, Let's
// Encrypt) used as a library; this package adds the chat itself and serves the
// page in web/, all in one binary.
package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
	"github.com/spf13/cobra"
)

//go:embed all:web/dist
var web embed.FS

const pageCSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; " +
	"object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

func main() {
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: "./chat_data"})
	app.RootCmd.Use = "nexra-chat"
	app.RootCmd.Short = "Nexra Chat"
	bind(app)
	app.RootCmd.AddCommand(ownerCommand(app))
	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}

// bind adds the chat to a PocketBase app.
func bind(app core.App) *chat {
	c := newChat(app)
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		e.InstallerFunc = nil // the owner is made with the "owner" command
		if err := trustProxy(e.App); err != nil {
			return err
		}
		c.routes(e.Router)

		dist, err := fs.Sub(web, "web/dist")
		if err != nil {
			return err
		}
		static := apis.Static(dist, true)
		e.Router.GET("/manifest.webmanifest", c.manifest)
		e.Router.GET("/{path...}", func(re *core.RequestEvent) error {
			if re.Request.URL.Path == "/icon.png" {
				if o, err := c.optionsRecord(c.app); err == nil && o.GetString("icon") != "" {
					re.Response.Header().Set("Cache-Control", "no-cache")
					return re.Redirect(http.StatusFound, optionFile(o, "icon"))
				}
			}
			h := re.Response.Header()
			h.Set("Content-Security-Policy", pageCSP)
			h.Set("Referrer-Policy", "no-referrer") // invite codes stay out of it
			if strings.HasPrefix(re.Request.PathValue("path"), "assets/") {
				h.Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				h.Set("Cache-Control", "no-cache")
			}
			return static(re)
		})
		return e.Next()
	})
	return c
}

// manifest lets a phone install the page, under the owner's title and icon.
func (c *chat) manifest(e *req) error {
	title := c.options().Title
	e.Response.Header().Set("Content-Type", "application/manifest+json")
	e.Response.Header().Set("Cache-Control", "no-cache")
	return e.JSON(http.StatusOK, map[string]any{
		"name": title, "short_name": title, "lang": "fa", "dir": "rtl", "start_url": "/", "display": "standalone",
		"background_color": "#f8f9fb", "theme_color": "#080e18",
		"icons": []map[string]string{{"src": "/icon.png", "sizes": "512x512", "type": "image/png"}},
	})
}

// trustProxy keeps PocketBase's setting for the visitor's address in step with
// CHAT_PROXY_HEADER: behind Nginx or Caddy the limits on sign-in attempts
// would otherwise count everybody as one visitor.
func trustProxy(app core.App) error {
	var want []string
	if h := os.Getenv("CHAT_PROXY_HEADER"); h != "" {
		want = []string{h}
	}
	s := app.Settings()
	if slices.Equal(s.TrustedProxy.Headers, want) {
		return nil
	}
	s.TrustedProxy.Headers = want
	return app.Save(s)
}

// ownerCommand makes the first owner, or gives an account a new password and
// the owner's level when nobody can sign in any more.
func ownerCommand(app core.App) *cobra.Command {
	return &cobra.Command{
		Use:          "owner <username>",
		Short:        "Creates an owner, or resets their password (CHAT_OWNER_PASSWORD, or a random one)",
		Args:         cobra.ExactArgs(1),
		SilenceUsage: true,
		RunE: func(cmd *cobra.Command, args []string) error {
			if err := app.RunAllMigrations(); err != nil {
				return err
			}
			username := strings.ToLower(strings.TrimSpace(args[0]))
			password := os.Getenv("CHAT_OWNER_PASSWORD")
			shown := "(from CHAT_OWNER_PASSWORD)"
			if password == "" {
				password = security.RandomString(14)
				shown = password
			}
			u, err := app.FindFirstRecordByData("users", "username", username)
			if err != nil {
				col, err := app.FindCollectionByNameOrId("users")
				if err != nil {
					return err
				}
				u = core.NewRecord(col)
				u.Set("username", username)
				u.Set("name", username)
			}
			u.Set("level", levelOwner)
			u.Set("blocked", false)
			u.SetPassword(password)
			if err := app.Save(u); err != nil {
				return err
			}
			fmt.Printf("Username: %s\nPassword: %s\n", username, shown)
			return nil
		},
	}
}
