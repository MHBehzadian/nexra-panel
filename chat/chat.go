package main

import (
	"net/http"
	"sort"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

type chat struct {
	app core.App
	hub *hub
}

func newChat(app core.App) *chat {
	c := &chat{app: app, hub: newHub(app)}
	c.hub.onPresence = c.presenceChanged
	return c
}

type req = core.RequestEvent

func (c *chat) routes(r *router.Router[*req]) {
	pub := r.Group("/api/chat")
	pub.GET("/info", c.info)
	pub.GET("/invites/{code}", c.inviteInfo)
	pub.POST("/join", c.join)

	g := r.Group("/api/chat")
	g.Bind(apis.RequireAuth("users"))
	g.BindFunc(func(e *req) error {
		if e.Auth.GetBool("blocked") {
			return e.ForbiddenError("دسترسی شما بسته شده است.", nil)
		}
		return e.Next()
	})
	g.GET("/state", c.state)
	g.PATCH("/me", c.updateMe)
	g.POST("/me/password", c.changePassword)

	g.POST("/rooms", c.createRoom)
	g.GET("/rooms/{id}", c.roomDetails)
	g.PATCH("/rooms/{id}", c.updateRoom)
	g.DELETE("/rooms/{id}", c.deleteRoom)
	g.POST("/rooms/{id}/members", c.addMembers)
	g.PATCH("/rooms/{id}/members/{user}", c.setMemberLevel)
	g.DELETE("/rooms/{id}/members/{user}", c.removeMember)

	g.GET("/rooms/{id}/messages", c.listMessages)
	g.POST("/rooms/{id}/messages", c.sendMessage)
	g.POST("/rooms/{id}/read", c.markRead)
	g.POST("/rooms/{id}/typing", c.typing)
	g.PATCH("/messages/{id}", c.editMessage)
	g.DELETE("/messages/{id}", c.deleteMessage)

	g.POST("/invites/{code}/accept", c.acceptInvite)

	staff := g.Group("/admin")
	staff.BindFunc(func(e *req) error {
		if !isStaff(e.Auth) {
			return e.ForbiddenError("این بخش فقط برای مدیران است.", nil)
		}
		return e.Next()
	})
	staff.GET("/users", c.listUsers)
	staff.POST("/users", c.createUser)
	staff.PATCH("/users/{id}", c.updateUser)
	staff.GET("/invites", c.listInvites)
	staff.POST("/invites", c.createInvite)
	staff.DELETE("/invites/{id}", c.deleteInvite)
	staff.PATCH("/options", c.updateOptions)
	staff.POST("/logo", c.setLogo)
	staff.DELETE("/logo", c.setLogo)
}

/* ----------------------------------------------------------------- views */

func isStaff(u *core.Record) bool { return u.GetString("level") != levelMember }

type userView struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Name     string `json:"name"`
	Level    string `json:"level"`
	Online   bool   `json:"online"`
	LastSeen string `json:"last_seen,omitempty"`
	Blocked  bool   `json:"blocked,omitempty"`
}

func (c *chat) userView(u *core.Record) userView {
	return userView{
		ID: u.Id, Username: u.GetString("username"), Name: u.GetString("name"), Level: u.GetString("level"),
		Online: c.hub.online(u.Id), LastSeen: u.GetString("last_seen"), Blocked: u.GetBool("blocked"),
	}
}

type optionsView struct {
	Title         string `json:"title"`
	Logo          string `json:"logo"` // its address, empty while there is none
	MembersCanDM  bool   `json:"members_can_dm"`
	GroupCreators string `json:"group_creators"` // the lowest level that makes groups
}

func (c *chat) optionsRecord(app core.App) (*core.Record, error) {
	return app.FindFirstRecordByFilter("options", "id != ''")
}

func (c *chat) options() optionsView {
	o, err := c.optionsRecord(c.app)
	if err != nil {
		return optionsView{Title: "Nexra Chat", GroupCreators: levelOwner}
	}
	return optionsView{o.GetString("title"), optionFile(o, "logo"), o.GetBool("members_can_dm"), o.GetString("group_creators")}
}

func optionFile(o *core.Record, field string) string {
	if name := o.GetString(field); name != "" {
		return "/api/files/" + o.BaseFilesPath() + "/" + name
	}
	return ""
}

// mayWrite says whether a may start a direct chat with b (and see them in the
// list of people): always when either is staff, otherwise as the owner set it.
func (o optionsView) mayWrite(a, b *core.Record) bool {
	return o.MembersCanDM || isStaff(a) || isStaff(b)
}

// mayCreateGroup says whether u may make a group, as the owner set it.
func (o optionsView) mayCreateGroup(u *core.Record) bool {
	switch u.GetString("level") {
	case levelOwner:
		return true
	case levelAdmin:
		return o.GroupCreators != levelOwner
	}
	return o.GroupCreators == levelMember
}

/* ----------------------------------------------------------------- state */

func (c *chat) info(e *req) error {
	o := c.options()
	return e.JSON(http.StatusOK, map[string]string{"title": o.Title, "logo": o.Logo})
}

// state is everything the page needs to open: the user, their rooms, and the
// people they may write to.
func (c *chat) state(e *req) error {
	opts := c.options()
	mine, err := c.app.FindAllRecords("members", dbx.HashExp{"user": e.Auth.Id})
	if err != nil {
		return err
	}
	rooms := make([]*roomView, 0, len(mine))
	for _, m := range mine {
		v, err := c.roomView(m)
		if err != nil {
			return err
		}
		rooms = append(rooms, v)
	}
	sort.Slice(rooms, func(i, j int) bool { return rooms[i].LastAt > rooms[j].LastAt })

	all, err := c.app.FindAllRecords("users", dbx.HashExp{"blocked": false})
	if err != nil {
		return err
	}
	people := []userView{}
	for _, u := range all {
		if u.Id != e.Auth.Id && opts.mayWrite(e.Auth, u) {
			people = append(people, c.userView(u))
		}
	}
	return e.JSON(http.StatusOK, map[string]any{
		"me": c.userView(e.Auth), "options": opts, "rooms": rooms, "people": people,
	})
}

// presenceChanged tells those who may see a user that they came or went.
func (c *chat) presenceChanged(user string, online bool) {
	u, err := c.app.FindRecordById("users", user)
	if err != nil {
		return
	}
	opts := c.options()
	shared := map[string]bool{}
	var ids []string
	if err := c.app.DB().NewQuery("SELECT DISTINCT b.user FROM members a JOIN members b ON b.room = a.room WHERE a.user = {:u}").
		Bind(dbx.Params{"u": user}).Column(&ids); err == nil {
		for _, id := range ids {
			shared[id] = true
		}
	}
	var to []string
	for _, id := range c.hub.onlineUsers() {
		if id == user {
			continue
		}
		if !shared[id] && !opts.MembersCanDM && !isStaff(u) {
			o, err := c.app.FindRecordById("users", id)
			if err != nil || !isStaff(o) {
				continue
			}
		}
		to = append(to, id)
	}
	c.hub.send(to, event{"type": "presence", "user": user, "online": online, "last_seen": u.GetString("last_seen")})
}

// refresh asks every page to load its state again (people or options changed).
func (c *chat) refresh() {
	c.hub.send(c.hub.onlineUsers(), event{"type": "refresh"})
}
