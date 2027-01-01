package main

import (
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/gabriel-vasile/mimetype"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
)

const pageSize = 50

type replyView struct {
	ID   string `json:"id"`
	Seq  int    `json:"seq"`
	Name string `json:"name"`
	Kind string `json:"kind"`
	Text string `json:"text"`
}

type messageView struct {
	ID       string     `json:"id"`
	Room     string     `json:"room"`
	Seq      int        `json:"seq"`
	Sender   string     `json:"sender"`
	Name     string     `json:"name"` // the sender's
	Kind     string     `json:"kind"`
	Text     string     `json:"text"`
	File     string     `json:"file,omitempty"`
	FileName string     `json:"file_name,omitempty"`
	FileSize int        `json:"file_size,omitempty"`
	Duration float64    `json:"duration,omitempty"`
	Width    int        `json:"width,omitempty"`
	Height   int        `json:"height,omitempty"`
	Reply    *replyView `json:"reply,omitempty"`
	Edited   bool       `json:"edited,omitempty"`
	Deleted  bool       `json:"deleted,omitempty"`
	Nonce    string     `json:"nonce,omitempty"`
	At       string     `json:"at"`
}

func nameOf(app core.App, user string) string {
	if user == "" {
		return ""
	}
	var name string
	_ = app.DB().Select("name").From("users").Where(dbx.HashExp{"id": user}).Row(&name)
	return name
}

func (c *chat) messageView(app core.App, m *core.Record) *messageView {
	v := &messageView{
		ID: m.Id, Room: m.GetString("room"), Seq: m.GetInt("seq"),
		Sender: m.GetString("sender"), Name: nameOf(app, m.GetString("sender")),
		Kind: m.GetString("kind"), Text: m.GetString("text"), File: m.GetString("file"),
		FileName: m.GetString("file_name"), FileSize: m.GetInt("file_size"), Duration: m.GetFloat("duration"),
		Width: m.GetInt("width"), Height: m.GetInt("height"),
		Edited: m.GetBool("edited"), Deleted: m.GetBool("deleted"), Nonce: m.GetString("nonce"), At: m.GetString("created"),
	}
	if id := m.GetString("reply_to"); id != "" && !v.Deleted {
		if r, err := app.FindRecordById("messages", id); err == nil {
			text := []rune(r.GetString("text"))
			if len(text) > 120 {
				text = text[:120]
			}
			v.Reply = &replyView{r.Id, r.GetInt("seq"), nameOf(app, r.GetString("sender")), r.GetString("kind"), string(text)}
			if r.GetBool("deleted") {
				v.Reply.Kind, v.Reply.Text = "text", "پیام حذف‌شده"
			}
		}
	}
	return v
}

// announce sends a new message to the room's members.
func (c *chat) announce(m *core.Record) {
	if m != nil {
		c.hub.send(c.memberIDs(c.app, m.GetString("room")), event{"type": "message", "message": c.messageView(c.app, m)})
	}
}

// post saves a message as the room's next one. Writes are one at a time in
// PocketBase's transactions, so the numbers have no gaps or doubles.
func post(tx core.App, room string, fill func(m *core.Record)) (*core.Record, error) {
	r, err := tx.FindRecordById("rooms", room)
	if err != nil {
		return nil, err
	}
	col, err := tx.FindCollectionByNameOrId("messages")
	if err != nil {
		return nil, err
	}
	seq := r.GetInt("last_seq") + 1
	m := core.NewRecord(col)
	fill(m)
	m.Set("room", room)
	m.Set("seq", seq)
	if err := tx.Save(m); err != nil {
		return nil, err
	}
	r.Set("last_seq", seq)
	r.Set("last_at", m.GetDateTime("created"))
	if err := tx.Save(r); err != nil {
		return nil, err
	}
	if sender := m.GetString("sender"); sender != "" {
		_, err = tx.DB().Update("members", dbx.Params{"read_seq": seq}, dbx.HashExp{"room": room, "user": sender}).Execute()
	}
	return m, err
}

// note is the group's own line: who made it, came or left.
func note(tx core.App, room, text string) (*core.Record, error) {
	return post(tx, room, func(m *core.Record) {
		m.Set("kind", "note")
		m.Set("text", text)
	})
}

/* ------------------------------------------------------------------ read */

// listMessages is the newest page, or the page before a message.
func (c *chat) listMessages(e *req) error {
	r, _, err := c.myRoom(e)
	if err != nil {
		return err
	}
	filter, params := "room = {:r}", dbx.Params{"r": r.Id}
	if n, err := strconv.Atoi(e.Request.URL.Query().Get("before")); err == nil {
		filter += " && seq < {:n}"
		params["n"] = n
	}
	ms, err := c.app.FindRecordsByFilter("messages", filter, "-seq", pageSize, 0, params)
	if err != nil {
		return err
	}
	slices.Reverse(ms)
	out := make([]*messageView, 0, len(ms))
	for _, m := range ms {
		out = append(out, c.messageView(c.app, m))
	}
	return e.JSON(http.StatusOK, map[string]any{"messages": out, "more": len(ms) == pageSize})
}

func (c *chat) markRead(e *req) error {
	r, me, err := c.myRoom(e)
	if err != nil {
		return err
	}
	var in struct {
		Seq int `json:"seq"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	seq := min(in.Seq, r.GetInt("last_seq"))
	if seq <= me.GetInt("read_seq") {
		return e.NoContent(http.StatusNoContent)
	}
	if _, err := c.app.NonconcurrentDB().Update("members", dbx.Params{"read_seq": seq},
		dbx.And(dbx.HashExp{"id": me.Id}, dbx.NewExp("read_seq < {:s}", dbx.Params{"s": seq}))).Execute(); err != nil {
		return err
	}

	ev := event{"type": "read", "room": r.Id, "user": e.Auth.Id, "seq": seq}
	// The ticks show whether anybody has read a message, so the others need to
	// hear of it only from the first reader: in a big group everybody reading
	// would otherwise mean everybody hearing about everybody.
	var others []int
	if err := c.app.DB().NewQuery("SELECT read_seq FROM members WHERE room = {:r} AND user != {:u} ORDER BY read_seq DESC LIMIT 2").
		Bind(dbx.Params{"r": r.Id, "u": e.Auth.Id}).Column(&others); err != nil {
		return err
	}
	if len(others) < 2 || seq > others[1] {
		c.hub.send(c.memberIDs(c.app, r.Id), ev)
	} else {
		c.hub.send([]string{e.Auth.Id}, ev)
	}
	return e.NoContent(http.StatusNoContent)
}

func (c *chat) typing(e *req) error {
	r, me, err := c.myRoom(e)
	if err != nil {
		return err
	}
	if maySend(r, me) {
		ids := slices.DeleteFunc(c.memberIDs(c.app, r.Id), func(id string) bool { return id == e.Auth.Id })
		c.hub.send(ids, event{"type": "typing", "room": r.Id, "user": e.Auth.Id, "name": e.Auth.GetString("name")})
	}
	return e.NoContent(http.StatusNoContent)
}

/* ----------------------------------------------------------------- write */

func maySend(room, member *core.Record) bool {
	return !room.GetBool("admins_only") || rank(member.GetString("level")) > 0
}

// fits says whether a file is what its message says it is.
func fits(kind string, f *filesystem.File) bool {
	if kind == "file" {
		return true
	}
	rd, err := f.Reader.Open()
	if err != nil {
		return false
	}
	defer rd.Close()
	mt, err := mimetype.DetectReader(rd)
	if err != nil {
		return false
	}
	if kind == "image" {
		return mt.Is("image/jpeg") || mt.Is("image/png") || mt.Is("image/gif") || mt.Is("image/webp")
	}
	// Browsers record voice into the containers that also hold video.
	t := mt.String()
	return strings.HasPrefix(t, "audio/") || mt.Is("application/ogg") || mt.Is("video/webm") || mt.Is("video/mp4")
}

func (c *chat) sendMessage(e *req) error {
	r, me, err := c.myRoom(e)
	if err != nil {
		return err
	}
	if !maySend(r, me) {
		return e.ForbiddenError("در این گروه فقط مدیران پیام می‌فرستند.", nil)
	}
	form := e.Request.FormValue
	kind, text, nonce := form("kind"), strings.TrimSpace(form("text")), form("nonce")
	if len([]rune(text)) > 8000 {
		return e.BadRequestError("پیام بیش از اندازه بلند است.", nil)
	}
	var file *filesystem.File
	switch kind {
	case "text":
		if text == "" {
			return e.BadRequestError("پیام خالی است.", nil)
		}
	case "image", "voice", "file":
		files, err := e.FindUploadedFiles("file")
		if err != nil || len(files) != 1 {
			return e.BadRequestError("فایلی نرسید.", nil)
		}
		file = files[0]
		if file.Size > maxFileSize {
			return e.BadRequestError("فایل بزرگ‌تر از ۲۰ مگابایت است.", nil)
		}
		if !fits(kind, file) {
			return e.BadRequestError("این نوع فایل پشتیبانی نمی‌شود.", nil)
		}
	default:
		return e.BadRequestError("نوع پیام نامعتبر است.", nil)
	}
	number := func(key string, most float64) float64 {
		n, err := strconv.ParseFloat(form(key), 64)
		if err != nil || math.IsNaN(n) {
			return 0
		}
		return max(0, min(n, most))
	}

	var m *core.Record
	repeat := false
	err = c.app.RunInTransaction(func(tx core.App) error {
		if nonce != "" {
			old, err := tx.FindFirstRecordByFilter("messages", "sender = {:s} && nonce = {:n}", dbx.Params{"s": e.Auth.Id, "n": nonce})
			if err == nil {
				m, repeat = old, true
				return nil
			}
		}
		reply := form("reply_to")
		if reply != "" {
			if _, err := tx.FindFirstRecordByFilter("messages", "id = {:id} && room = {:r} && deleted = false",
				dbx.Params{"id": reply, "r": r.Id}); err != nil {
				reply = ""
			}
		}
		m, err = post(tx, r.Id, func(m *core.Record) {
			m.Set("sender", e.Auth.Id)
			m.Set("kind", kind)
			m.Set("text", text)
			m.Set("reply_to", reply)
			m.Set("nonce", nonce)
			if file != nil {
				m.Set("file", file)
				m.Set("file_size", file.Size)
				name := []rune(file.OriginalName)
				m.Set("file_name", string(name[max(0, len(name)-200):]))
				m.Set("duration", number("duration", 3600))
				m.Set("width", int(number("width", 20000)))
				m.Set("height", int(number("height", 20000)))
			}
		})
		return err
	})
	if err != nil {
		return err
	}
	if !repeat {
		c.announce(m)
	}
	return e.JSON(http.StatusOK, c.messageView(c.app, m))
}

// myMessage is the message of the request, with the user's membership of its room.
func (c *chat) myMessage(e *req) (*core.Record, *core.Record, error) {
	m, err := c.app.FindRecordById("messages", e.Request.PathValue("id"))
	if err == nil {
		var me *core.Record
		if me, err = c.member(c.app, m.GetString("room"), e.Auth.Id); err == nil && m.GetString("kind") != "note" && !m.GetBool("deleted") {
			return m, me, nil
		}
	}
	return nil, nil, e.NotFoundError("این پیام پیدا نشد.", nil)
}

func (c *chat) messageChanged(e *req, m *core.Record) error {
	v := c.messageView(c.app, m)
	c.hub.send(c.memberIDs(c.app, v.Room), event{"type": "changed", "message": v})
	return e.JSON(http.StatusOK, v)
}

func (c *chat) editMessage(e *req) error {
	m, _, err := c.myMessage(e)
	if err != nil {
		return err
	}
	if m.GetString("sender") != e.Auth.Id {
		return e.ForbiddenError("فقط پیام خودتان را می‌توانید ویرایش کنید.", nil)
	}
	var in struct {
		Text string `json:"text"`
	}
	if err := e.BindBody(&in); err != nil {
		return e.BadRequestError("", err)
	}
	in.Text = strings.TrimSpace(in.Text)
	if len([]rune(in.Text)) > 8000 {
		return e.BadRequestError("پیام بیش از اندازه بلند است.", nil)
	}
	if in.Text == "" && m.GetString("kind") == "text" {
		return e.BadRequestError("پیام خالی است.", nil)
	}
	m.Set("text", in.Text)
	m.Set("edited", true)
	if err := c.app.Save(m); err != nil {
		return err
	}
	return c.messageChanged(e, m)
}

// deleteMessage empties a message, file included; its place in the order stays.
func (c *chat) deleteMessage(e *req) error {
	m, me, err := c.myMessage(e)
	if err != nil {
		return err
	}
	if m.GetString("sender") != e.Auth.Id && rank(me.GetString("level")) < 1 {
		return e.ForbiddenError("اجازه حذف این پیام را ندارید.", nil)
	}
	m.Set("deleted", true)
	m.Set("text", "")
	m.Set("file", nil)
	m.Set("file_name", "")
	m.Set("reply_to", "")
	if err := c.app.Save(m); err != nil {
		return err
	}
	return c.messageChanged(e, m)
}
