package main

import (
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

type roomView struct {
	ID         string       `json:"id"`
	Type       string       `json:"type"`
	Name       string       `json:"name"`
	AdminsOnly bool         `json:"admins_only"`
	LastSeq    int          `json:"last_seq"`
	LastAt     string       `json:"last_at"`
	ReadSeq    int          `json:"read_seq"` // this user's
	SeenSeq    int          `json:"seen_seq"` // the furthest anybody else has read
	Level      string       `json:"level"`    // this user's, in the group
	Count      int          `json:"count"`
	Peer       *userView    `json:"peer,omitempty"`
	Last       *messageView `json:"last,omitempty"`
}

type memberView struct {
	userView
	RoomLevel string `json:"room_level"`
}

func rank(level string) int {
	switch level {
	case levelOwner:
		return 2
	case levelAdmin:
		return 1
	}
	return 0
}

// roomView is a room as one of its members sees it.
func (c *chat) roomView(m *core.Record) (*roomView, error) {
	r, err := c.app.FindRecordById("rooms", m.GetString("room"))
	if err != nil {
		return nil, err
	}
	v := &roomView{
		ID: r.Id, Type: r.GetString("type"), Name: r.GetString("name"), AdminsOnly: r.GetBool("admins_only"),
		LastSeq: r.GetInt("last_seq"), LastAt: r.GetString("last_at"),
		ReadSeq: m.GetInt("read_seq"), Level: m.GetString("level"),
	}
	err = c.app.DB().NewQuery("SELECT COUNT(*), COALESCE(MAX(CASE WHEN user != {:u} THEN read_seq END), 0) FROM members WHERE room = {:r}").
		Bind(dbx.Params{"u": m.GetString("user"), "r": r.Id}).Row(&v.Count, &v.SeenSeq)
	if err != nil {
		return nil, err
	}
	if v.Type == "direct" {
		a, b, _ := strings.Cut(r.GetString("pair"), ":")
		if a == m.GetString("user") {
			a = b
		}
		if u, err := c.app.FindRecordById("users", a); err == nil {
			p := c.userView(u)
			v.Peer = &p
			v.Name = p.Name
		}
	}
	last, err := c.app.FindRecordsByFilter("messages", "room = {:r}", "-seq", 1, 0, dbx.Params{"r": r.Id})
	if err == nil && len(last) == 1 {
		v.Last = c.messageView(c.app, last[0])
	}
	return v, nil
}

func (c *chat) memberIDs(app core.App, room string) []string {
	var ids []string
	_ = app.DB().Select("user").From("members").Where(dbx.HashExp{"room": room}).Column(&ids)
	return ids
}

func (c *chat) member(app core.App, room, user string) (*core.Record, error) {
	return app.FindFirstRecordByFilter("members", "room = {:r} && user = {:u}", dbx.Params{"r": room, "u": user})
}

// myRoom is the room of the request and the user's membership of it. Somebody
// who isn't a member gets the same answer as for a room that doesn't exist.
func (c *chat) myRoom(e *req) (*core.Record, *core.Record, error) {
	id := e.Request.PathValue("id")
	m, err := c.member(c.app, id, e.Auth.Id)
	if err != nil {
		return nil, nil, e.NotFoundError("این گفتگو پیدا نشد.", nil)
	}
	r, err := c.app.FindRecordById("rooms", id)
	if err != nil {
		return nil, nil, e.NotFoundError("این گفتگو پیدا نشد.", nil)
	}
	return r, m, nil
}

// myGroup is myRoom for a group in which the user is at least an admin.
func (c *chat) myGroup(e *req) (*core.Record, *core.Record, error) {
	r, m, err := c.myRoom(e)
	if err != nil {
		return nil, nil, err
	}
	if r.GetString("type") != "group" {
		return nil, nil, e.BadRequestError("این کار فقط برای گروه‌هاست.", nil)
	}
	if rank(m.GetString("level")) < 1 {
		return nil, nil, e.ForbiddenError("فقط مدیران گروه می‌توانند این کار را بکنند.", nil)
	}
	return r, m, nil
}

// roomChanged makes the members' pages load the room again.
func (c *chat) roomChanged(room string, alsoTo ...string) {
	c.hub.send(append(c.memberIDs(c.app, room), alsoTo...), event{"type": "room", "room": room})
}

/* ---------------------------------------------------------------- create */

func (c *chat) createRoom(e *req) error {
	var in struct {
		User       string   `json:"user"` // a direct chat with this user
		Name       string   `json:"name"` // or a group
		Members    []string `json:"members"`
		AdminsOnly bool     `json:"admins_only"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if in.User != "" {
		return c.openDirect(e, in.User)
	}

	if !c.options().mayCreateGroup(e.Auth) {
		return e.ForbiddenError("ساخت گروه برای شما بسته است؛ از مالک بخواهید.", nil)
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || len([]rune(in.Name)) > 80 {
		return e.BadRequestError("برای گروه نامی بین ۱ تا ۸۰ حرف بنویسید.", nil)
	}
	people, err := c.addable(e, in.Members)
	if err != nil {
		return err
	}
	var roomID string
	err = c.app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCollectionByNameOrId("rooms")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		r.Set("type", "group")
		r.Set("name", in.Name)
		r.Set("admins_only", in.AdminsOnly)
		r.Set("last_at", types.NowDateTime())
		if err := tx.Save(r); err != nil {
			return err
		}
		roomID = r.Id
		if err := addMember(tx, r, e.Auth.Id, levelOwner); err != nil {
			return err
		}
		for _, u := range people {
			if err := addMember(tx, r, u.Id, levelMember); err != nil {
				return err
			}
		}
		_, err = note(tx, r.Id, fmt.Sprintf("%s گروه «%s» را ساخت", e.Auth.GetString("name"), in.Name))
		return err
	})
	if err != nil {
		return err
	}
	c.roomChanged(roomID)
	return c.replyRoom(e, roomID)
}

func (c *chat) replyRoom(e *req, room string) error {
	m, err := c.member(c.app, room, e.Auth.Id)
	if err != nil {
		return err
	}
	v, err := c.roomView(m)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, v)
}

func (c *chat) openDirect(e *req, other string) error {
	u, err := c.app.FindRecordById("users", other)
	if err != nil || u.GetBool("blocked") || u.Id == e.Auth.Id {
		return e.BadRequestError("این کاربر پیدا نشد.", nil)
	}
	ids := []string{e.Auth.Id, u.Id}
	slices.Sort(ids)
	pair := ids[0] + ":" + ids[1]
	if r, err := c.app.FindFirstRecordByData("rooms", "pair", pair); err == nil {
		return c.replyRoom(e, r.Id)
	}
	if !c.options().mayWrite(e.Auth, u) {
		return e.ForbiddenError("پیام خصوصی بین اعضا بسته است.", nil)
	}
	var roomID string
	err = c.app.RunInTransaction(func(tx core.App) error {
		if r, err := tx.FindFirstRecordByData("rooms", "pair", pair); err == nil {
			roomID = r.Id // both opened it at the same moment
			return nil
		}
		col, err := tx.FindCollectionByNameOrId("rooms")
		if err != nil {
			return err
		}
		r := core.NewRecord(col)
		r.Set("type", "direct")
		r.Set("pair", pair)
		r.Set("last_at", types.NowDateTime())
		if err := tx.Save(r); err != nil {
			return err
		}
		roomID = r.Id
		for _, id := range ids {
			if err := addMember(tx, r, id, levelMember); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return c.replyRoom(e, roomID)
}

// addMember adds a user who starts with nothing unread.
func addMember(tx core.App, room *core.Record, user, level string) error {
	col, err := tx.FindCollectionByNameOrId("members")
	if err != nil {
		return err
	}
	m := core.NewRecord(col)
	m.Set("room", room.Id)
	m.Set("user", user)
	m.Set("level", level)
	m.Set("read_seq", room.GetInt("last_seq"))
	return tx.Save(m)
}

// addable are the named users, all of whom the request's user may add.
func (c *chat) addable(e *req, ids []string) ([]*core.Record, error) {
	slices.Sort(ids)
	ids = slices.Compact(ids)
	if len(ids) > 500 {
		return nil, e.BadRequestError("هر بار حداکثر ۵۰۰ نفر را اضافه کنید.", nil)
	}
	opts := c.options()
	var out []*core.Record
	for _, id := range ids {
		if id == e.Auth.Id {
			continue
		}
		u, err := c.app.FindRecordById("users", id)
		if err != nil || u.GetBool("blocked") || !opts.mayWrite(e.Auth, u) {
			return nil, e.BadRequestError("یکی از افراد انتخاب‌شده در دسترس نیست.", nil)
		}
		out = append(out, u)
	}
	return out, nil
}

/* ---------------------------------------------------------------- manage */

func (c *chat) roomDetails(e *req) error {
	r, m, err := c.myRoom(e)
	if err != nil {
		return err
	}
	v, err := c.roomView(m)
	if err != nil {
		return err
	}
	ms, err := c.app.FindRecordsByFilter("members", "room = {:r}", "created", 0, 0, dbx.Params{"r": r.Id})
	if err != nil {
		return err
	}
	c.app.ExpandRecords(ms, []string{"user"}, nil)
	members := []memberView{}
	for _, x := range ms {
		if u := x.ExpandedOne("user"); u != nil {
			members = append(members, memberView{c.userView(u), x.GetString("level")})
		}
	}
	slices.SortStableFunc(members, func(a, b memberView) int { return rank(b.RoomLevel) - rank(a.RoomLevel) })
	return e.JSON(http.StatusOK, map[string]any{"room": v, "members": members})
}

func (c *chat) updateRoom(e *req) error {
	r, _, err := c.myGroup(e)
	if err != nil {
		return err
	}
	var in struct {
		Name       *string `json:"name"`
		AdminsOnly *bool   `json:"admins_only"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	var said *core.Record
	err = c.app.RunInTransaction(func(tx core.App) error {
		r, err := tx.FindRecordById("rooms", r.Id)
		if err != nil {
			return err
		}
		if in.AdminsOnly != nil {
			r.Set("admins_only", *in.AdminsOnly)
		}
		renamed := false
		if in.Name != nil {
			name := strings.TrimSpace(*in.Name)
			if name == "" || len([]rune(name)) > 80 {
				return e.BadRequestError("برای گروه نامی بین ۱ تا ۸۰ حرف بنویسید.", nil)
			}
			renamed = name != r.GetString("name")
			r.Set("name", name)
		}
		if err := tx.Save(r); err != nil {
			return err
		}
		if renamed {
			said, err = note(tx, r.Id, fmt.Sprintf("%s نام گروه را «%s» گذاشت", e.Auth.GetString("name"), r.GetString("name")))
		}
		return err
	})
	if err != nil {
		return err
	}
	c.announce(said)
	c.roomChanged(r.Id)
	return c.replyRoom(e, r.Id)
}

func (c *chat) deleteRoom(e *req) error {
	r, m, err := c.myGroup(e)
	if err != nil {
		return err
	}
	if m.GetString("level") != levelOwner {
		return e.ForbiddenError("فقط سازنده گروه می‌تواند آن را حذف کند.", nil)
	}
	ids := c.memberIDs(c.app, r.Id)
	if err := c.app.Delete(r); err != nil {
		return err
	}
	c.hub.send(ids, event{"type": "left", "room": r.Id})
	return e.NoContent(http.StatusNoContent)
}

func (c *chat) addMembers(e *req) error {
	r, _, err := c.myGroup(e)
	if err != nil {
		return err
	}
	var in struct {
		Users []string `json:"users"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	people, err := c.addable(e, in.Users)
	if err != nil {
		return err
	}
	said, err := c.enter(r.Id, people, func(names string) string {
		return fmt.Sprintf("%s %s را اضافه کرد", e.Auth.GetString("name"), names)
	})
	if err != nil {
		return err
	}
	c.announce(said)
	c.roomChanged(r.Id)
	return c.replyRoom(e, r.Id)
}

// enter adds those who aren't in the group yet, with one note about them.
func (c *chat) enter(room string, people []*core.Record, text func(names string) string) (said *core.Record, err error) {
	err = c.app.RunInTransaction(func(tx core.App) error {
		said, err = enterTx(tx, room, people, text)
		return err
	})
	return said, err
}

func enterTx(tx core.App, room string, people []*core.Record, text func(names string) string) (*core.Record, error) {
	r, err := tx.FindRecordById("rooms", room)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, u := range people {
		n, err := tx.CountRecords("members", dbx.HashExp{"room": room, "user": u.Id})
		if err != nil {
			return nil, err
		}
		if n > 0 {
			continue
		}
		if err := addMember(tx, r, u.Id, levelMember); err != nil {
			return nil, err
		}
		names = append(names, u.GetString("name"))
	}
	if len(names) == 0 {
		return nil, nil
	}
	shown := strings.Join(names, "، ")
	if len(names) > 5 {
		shown = fmt.Sprintf("%s و %s نفر دیگر", strings.Join(names[:4], "، "), faDigits(len(names)-4))
	}
	return note(tx, room, text(shown))
}

func (c *chat) setMemberLevel(e *req) error {
	r, me, err := c.myGroup(e)
	if err != nil {
		return err
	}
	if me.GetString("level") != levelOwner {
		return e.ForbiddenError("فقط سازنده گروه سطح اعضا را تعیین می‌کند.", nil)
	}
	var in struct {
		Level string `json:"level"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if in.Level != levelAdmin && in.Level != levelMember && in.Level != levelOwner {
		return e.BadRequestError("سطح نامعتبر است.", nil)
	}
	user := e.Request.PathValue("user")
	if user == e.Auth.Id {
		return e.BadRequestError("سطح خودتان را نمی‌توانید عوض کنید؛ گروه را به یکی دیگر واگذار کنید.", nil)
	}
	err = c.app.RunInTransaction(func(tx core.App) error {
		m, err := c.member(tx, r.Id, user)
		if err != nil {
			return e.NotFoundError("این عضو در گروه نیست.", nil)
		}
		m.Set("level", in.Level)
		if err := tx.Save(m); err != nil {
			return err
		}
		if in.Level != levelOwner {
			return nil
		}
		// Handing the group over: there is one owner.
		mine, err := c.member(tx, r.Id, e.Auth.Id)
		if err != nil {
			return err
		}
		mine.Set("level", levelAdmin)
		return tx.Save(mine)
	})
	if err != nil {
		return err
	}
	c.roomChanged(r.Id)
	return c.replyRoom(e, r.Id)
}

// removeMember takes a member out of a group, or lets the user leave it.
func (c *chat) removeMember(e *req) error {
	r, me, err := c.myRoom(e)
	if err != nil {
		return err
	}
	if r.GetString("type") != "group" {
		return e.BadRequestError("این کار فقط برای گروه‌هاست.", nil)
	}
	user := e.Request.PathValue("user")
	leaving := user == e.Auth.Id
	m, err := c.member(c.app, r.Id, user)
	if err != nil {
		return e.NotFoundError("این عضو در گروه نیست.", nil)
	}
	if !leaving && rank(me.GetString("level")) <= rank(m.GetString("level")) {
		return e.ForbiddenError("اجازه حذف این عضو را ندارید.", nil)
	}
	said, err := c.leave(r.Id, user, func(name string) string {
		if leaving {
			return fmt.Sprintf("%s گروه را ترک کرد", name)
		}
		return fmt.Sprintf("%s %s را از گروه حذف کرد", e.Auth.GetString("name"), name)
	})
	if err != nil {
		return err
	}
	c.hub.send([]string{user}, event{"type": "left", "room": r.Id})
	c.announce(said)
	c.roomChanged(r.Id)
	return e.NoContent(http.StatusNoContent)
}

// leave removes a membership. A group whose owner leaves goes to its oldest
// admin, or oldest member; an empty one is deleted.
func (c *chat) leave(room, user string, text func(name string) string) (said *core.Record, err error) {
	err = c.app.RunInTransaction(func(tx core.App) error {
		m, err := c.member(tx, room, user)
		if err != nil {
			return err
		}
		if err := tx.Delete(m); err != nil {
			return err
		}
		rest, err := tx.FindRecordsByFilter("members", "room = {:r}", "created", 0, 0, dbx.Params{"r": room})
		if err != nil {
			return err
		}
		if len(rest) == 0 {
			r, err := tx.FindRecordById("rooms", room)
			if err != nil {
				return err
			}
			return tx.Delete(r)
		}
		if m.GetString("level") == levelOwner {
			next := rest[0]
			for _, x := range rest {
				if x.GetString("level") == levelAdmin {
					next = x
					break
				}
			}
			next.Set("level", levelOwner)
			if err := tx.Save(next); err != nil {
				return err
			}
		}
		u, err := tx.FindRecordById("users", user)
		if err != nil {
			return err
		}
		said, err = note(tx, room, text(u.GetString("name")))
		return err
	})
	return said, err
}

func faDigits(n int) string {
	var b strings.Builder
	for _, d := range fmt.Sprint(n) {
		b.WriteRune('۰' + d - '0')
	}
	return b.String()
}
