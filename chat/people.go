package main

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
	"github.com/pocketbase/pocketbase/tools/types"
)

var usernameRe = regexp.MustCompile(`^[a-z0-9_.]{3,32}$`)

type account struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	Password string `json:"password"`
}

func checkName(e *req, name string) (string, error) {
	name = strings.TrimSpace(name)
	if n := len([]rune(name)); n == 0 || n > 60 {
		return "", e.BadRequestError("نام را بنویسید (حداکثر ۶۰ حرف).", nil)
	}
	return name, nil
}

func checkPassword(e *req, p string) error {
	if len(p) < 8 || len(p) > 70 {
		return e.BadRequestError("رمز عبور باید دست‌کم ۸ حرف باشد.", nil)
	}
	return nil
}

// newUser checks and saves an account.
func newUser(e *req, tx core.App, a account, level string) (*core.Record, error) {
	a.Username = strings.ToLower(strings.TrimSpace(a.Username))
	if !usernameRe.MatchString(a.Username) {
		return nil, e.BadRequestError("نام کاربری باید ۳ تا ۳۲ حرف انگلیسی، عدد، نقطه یا _ باشد.", nil)
	}
	name, err := checkName(e, a.Name)
	if err != nil {
		return nil, err
	}
	if err := checkPassword(e, a.Password); err != nil {
		return nil, err
	}
	if _, err := tx.FindFirstRecordByData("users", "username", a.Username); err == nil {
		return nil, e.BadRequestError("این نام کاربری گرفته شده است.", nil)
	}
	col, err := tx.FindCollectionByNameOrId("users")
	if err != nil {
		return nil, err
	}
	u := core.NewRecord(col)
	u.Set("username", a.Username)
	u.Set("name", name)
	u.Set("level", level)
	u.SetPassword(a.Password)
	return u, tx.Save(u)
}

/* -------------------------------------------------------------------- me */

func (c *chat) updateMe(e *req) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	name, err := checkName(e, in.Name)
	if err != nil {
		return err
	}
	e.Auth.Set("name", name)
	if err := c.app.Save(e.Auth); err != nil {
		return err
	}
	c.refresh()
	return e.JSON(http.StatusOK, c.userView(e.Auth))
}

// changePassword signs the user out everywhere; the page signs in again.
func (c *chat) changePassword(e *req) error {
	var in struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if !e.Auth.ValidatePassword(in.Old) {
		return e.BadRequestError("رمز فعلی درست نیست.", nil)
	}
	if err := checkPassword(e, in.New); err != nil {
		return err
	}
	e.Auth.SetPassword(in.New)
	if err := c.app.Save(e.Auth); err != nil {
		return err
	}
	c.hub.kick(e.Auth.Id)
	return e.NoContent(http.StatusNoContent)
}

/* ---------------------------------------------------------------- manage */

func (c *chat) listUsers(e *req) error {
	us, err := c.app.FindRecordsByFilter("users", "id != ''", "created", 0, 0)
	if err != nil {
		return err
	}
	out := make([]userView, 0, len(us))
	for _, u := range us {
		out = append(out, c.userView(u))
	}
	return e.JSON(http.StatusOK, out)
}

func (c *chat) createUser(e *req) error {
	var in struct {
		account
		Level string `json:"level"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if err := mayGive(e, in.Level); err != nil {
		return err
	}
	u, err := newUser(e, c.app, in.account, in.Level)
	if err != nil {
		return err
	}
	c.refresh()
	return e.JSON(http.StatusOK, c.userView(u))
}

// mayGive: an owner gives any level, an admin only makes members.
func mayGive(e *req, level string) error {
	if level != levelOwner && level != levelAdmin && level != levelMember {
		return e.BadRequestError("سطح نامعتبر است.", nil)
	}
	if e.Auth.GetString("level") != levelOwner && level != levelMember {
		return e.ForbiddenError("فقط مالک می‌تواند مدیر تعیین کند.", nil)
	}
	return nil
}

func (c *chat) updateUser(e *req) error {
	u, err := c.app.FindRecordById("users", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("این کاربر پیدا نشد.", nil)
	}
	if u.Id == e.Auth.Id {
		return e.BadRequestError("حساب خودتان را از بخش پروفایل عوض کنید.", nil)
	}
	if e.Auth.GetString("level") != levelOwner && isStaff(u) {
		return e.ForbiddenError("فقط مالک می‌تواند حساب مدیران را عوض کند.", nil)
	}
	var in struct {
		Name     *string `json:"name"`
		Level    *string `json:"level"`
		Blocked  *bool   `json:"blocked"`
		Password *string `json:"password"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if in.Name != nil {
		name, err := checkName(e, *in.Name)
		if err != nil {
			return err
		}
		u.Set("name", name)
	}
	if in.Level != nil {
		if err := mayGive(e, *in.Level); err != nil {
			return err
		}
		u.Set("level", *in.Level)
	}
	out := false
	if in.Blocked != nil {
		u.Set("blocked", *in.Blocked)
		out = *in.Blocked
	}
	if in.Password != nil {
		if err := checkPassword(e, *in.Password); err != nil {
			return err
		}
		u.SetPassword(*in.Password)
		out = true
	}
	if out {
		u.RefreshTokenKey() // ends every session
	}
	if err := c.app.Save(u); err != nil {
		return err
	}
	if out {
		c.hub.kick(u.Id)
	}
	c.refresh()
	return e.JSON(http.StatusOK, c.userView(u))
}

func (c *chat) updateOptions(e *req) error {
	if e.Auth.GetString("level") != levelOwner {
		return e.ForbiddenError("فقط مالک می‌تواند تنظیمات را عوض کند.", nil)
	}
	var in struct {
		Title         *string `json:"title"`
		MembersCanDM  *bool   `json:"members_can_dm"`
		GroupCreators *string `json:"group_creators"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	o, err := c.optionsRecord(c.app)
	if err != nil {
		return err
	}
	if in.Title != nil {
		t := strings.TrimSpace(*in.Title)
		if t == "" || len([]rune(t)) > 40 {
			return e.BadRequestError("عنوان را بنویسید (حداکثر ۴۰ حرف).", nil)
		}
		o.Set("title", t)
	}
	if in.MembersCanDM != nil {
		o.Set("members_can_dm", *in.MembersCanDM)
	}
	if in.GroupCreators != nil {
		switch *in.GroupCreators {
		case levelOwner, levelAdmin, levelMember:
		default:
			return e.BadRequestError("این سطح وجود ندارد.", nil)
		}
		o.Set("group_creators", *in.GroupCreators)
	}
	if err := c.app.Save(o); err != nil {
		return err
	}
	c.refresh()
	return e.JSON(http.StatusOK, c.options())
}

// setLogo takes the owner's logo, or removes it when no files come with it.
func (c *chat) setLogo(e *req) error {
	if e.Auth.GetString("level") != levelOwner {
		return e.ForbiddenError("فقط مالک می‌تواند تنظیمات را عوض کند.", nil)
	}
	o, err := c.optionsRecord(c.app)
	if err != nil {
		return err
	}
	for _, field := range []string{"logo", "icon"} {
		if e.Request.Method == http.MethodDelete {
			o.Set(field, nil)
			continue
		}
		files, err := e.FindUploadedFiles(field)
		if err != nil || len(files) != 1 {
			return e.BadRequestError("فایلی نرسید.", nil)
		}
		o.Set(field, files[0])
	}
	if err := c.app.Save(o); err != nil {
		return e.BadRequestError("لوگو باید عکس PNG و حداکثر ۲ مگابایت باشد.", err)
	}
	c.refresh()
	return e.JSON(http.StatusOK, c.options())
}

/* --------------------------------------------------------------- invites */

type inviteView struct {
	ID       string `json:"id"`
	Code     string `json:"code"`
	Level    string `json:"level"`
	Room     string `json:"room"` // the group's name
	UsesLeft int    `json:"uses_left"`
	Expires  string `json:"expires"`
}

func (c *chat) inviteView(i *core.Record) inviteView {
	v := inviteView{i.Id, i.GetString("code"), i.GetString("level"), "", i.GetInt("uses_left"), i.GetString("expires")}
	if r, err := c.app.FindRecordById("rooms", i.GetString("room")); err == nil {
		v.Room = r.GetString("name")
	}
	return v
}

func (c *chat) listInvites(e *req) error {
	is, err := c.app.FindRecordsByFilter("invites", "uses_left > 0 && expires > @now", "-created", 0, 0)
	if err != nil {
		return err
	}
	out := make([]inviteView, 0, len(is))
	for _, i := range is {
		// An admin sees no links that make admins: using one would be a way up.
		if i.GetString("level") == levelAdmin && e.Auth.GetString("level") != levelOwner {
			continue
		}
		out = append(out, c.inviteView(i))
	}
	return e.JSON(http.StatusOK, out)
}

func (c *chat) createInvite(e *req) error {
	var in struct {
		Level string `json:"level"`
		Room  string `json:"room"`
		Uses  int    `json:"uses"`
		Days  int    `json:"days"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	if in.Level == levelOwner {
		return e.BadRequestError("سطح نامعتبر است.", nil)
	}
	if err := mayGive(e, in.Level); err != nil {
		return err
	}
	if in.Uses < 1 || in.Uses > 1000 || in.Days < 1 || in.Days > 365 {
		return e.BadRequestError("تعداد باید ۱ تا ۱۰۰۰ و مهلت ۱ تا ۳۶۵ روز باشد.", nil)
	}
	if in.Room != "" {
		m, err := c.member(c.app, in.Room, e.Auth.Id)
		if err != nil || rank(m.GetString("level")) < 1 {
			return e.ForbiddenError("فقط برای گروهی که مدیرش هستید می‌توانید دعوت بسازید.", nil)
		}
	}
	col, err := c.app.FindCollectionByNameOrId("invites")
	if err != nil {
		return err
	}
	i := core.NewRecord(col)
	i.Set("code", security.RandomString(20))
	i.Set("level", in.Level)
	i.Set("room", in.Room)
	i.Set("uses_left", in.Uses)
	i.Set("expires", types.NowDateTime().Add(time.Duration(in.Days)*24*time.Hour))
	i.Set("creator", e.Auth.Id)
	if err := c.app.Save(i); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, c.inviteView(i))
}

func (c *chat) deleteInvite(e *req) error {
	i, err := c.app.FindRecordById("invites", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("این دعوت پیدا نشد.", nil)
	}
	if err := c.app.Delete(i); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

// findInvite is a link that still works: also not once whoever made it is
// blocked.
func findInvite(app core.App, code string) (*core.Record, error) {
	return app.FindFirstRecordByFilter("invites",
		"code = {:c} && uses_left > 0 && expires > @now && creator.blocked = false && creator.level != 'member'", dbx.Params{"c": code})
}

const badInvite = "این لینک دعوت معتبر نیست یا مهلتش تمام شده است."

func (c *chat) inviteInfo(e *req) error {
	i, err := findInvite(c.app, e.Request.PathValue("code"))
	if err != nil {
		return e.NotFoundError(badInvite, nil)
	}
	o := c.options()
	return e.JSON(http.StatusOK, map[string]string{"title": o.Title, "logo": o.Logo, "room": c.inviteView(i).Room})
}

func useInvite(tx core.App, i, u *core.Record) (*core.Record, error) {
	i.Set("uses_left", i.GetInt("uses_left")-1)
	if err := tx.Save(i); err != nil {
		return nil, err
	}
	room := i.GetString("room")
	if room == "" {
		return nil, nil
	}
	return enterTx(tx, room, []*core.Record{u}, func(name string) string {
		return fmt.Sprintf("%s با لینک دعوت وارد گروه شد", name)
	})
}

// join makes an account from an invite link, and puts it in the link's group.
func (c *chat) join(e *req) error {
	var in struct {
		account
		Code string `json:"code"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	var said *core.Record
	err := c.app.RunInTransaction(func(tx core.App) error {
		i, err := findInvite(tx, in.Code)
		if err != nil {
			return e.BadRequestError(badInvite, nil)
		}
		u, err := newUser(e, tx, in.account, i.GetString("level"))
		if err != nil {
			return err
		}
		said, err = useInvite(tx, i, u)
		return err
	})
	if err != nil {
		return err
	}
	if said != nil {
		c.announce(said)
		c.roomChanged(said.GetString("room"))
	}
	c.refresh()
	return e.NoContent(http.StatusNoContent)
}

// acceptInvite: somebody with an account opened a group's link.
func (c *chat) acceptInvite(e *req) error {
	var said *core.Record
	var room string
	err := c.app.RunInTransaction(func(tx core.App) error {
		i, err := findInvite(tx, e.Request.PathValue("code"))
		if err != nil {
			return e.NotFoundError(badInvite, nil)
		}
		if room = i.GetString("room"); room == "" {
			return nil
		}
		if _, err := c.member(tx, room, e.Auth.Id); err == nil {
			return nil // already in it
		}
		said, err = useInvite(tx, i, e.Auth)
		return err
	})
	if err != nil {
		return err
	}
	if said != nil {
		c.announce(said)
		c.roomChanged(room)
	}
	return e.JSON(http.StatusOK, map[string]string{"room": room})
}
