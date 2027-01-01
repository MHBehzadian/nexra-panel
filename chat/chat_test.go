package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// A server on a fresh database, with an owner, an admin and three members.
type world struct {
	t   *testing.T
	app core.App
	url string
}

type person struct {
	w     *world
	id    string
	token string
}

func start(t *testing.T) (*world, map[string]*person) {
	t.Helper()
	app := core.NewBaseApp(core.BaseAppConfig{DataDir: t.TempDir()})
	c := bind(app)
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	app.Settings().RateLimits.Enabled = false
	r, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	c.routes(r)
	mux, err := r.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(mux)
	t.Cleanup(func() {
		srv.CloseClientConnections()
		srv.Close()
		c.hub.close()
		_ = app.ResetBootstrapState()
	})
	w := &world{t, app, srv.URL}
	col, _ := app.FindCollectionByNameOrId("users")
	people := map[string]*person{}
	for name, level := range map[string]string{"owner": levelOwner, "admin": levelAdmin, "ali": levelMember, "sara": levelMember, "reza": levelMember} {
		u := core.NewRecord(col)
		u.Set("username", name)
		u.Set("name", name)
		u.Set("level", level)
		u.SetPassword("password1")
		if err := app.Save(u); err != nil {
			t.Fatal(err)
		}
		people[name] = &person{w: w, id: u.Id, token: w.login(name, "password1")}
	}
	return w, people
}

func (w *world) login(name, password string) string {
	body, _ := json.Marshal(map[string]string{"identity": name, "password": password})
	res, err := http.Post(w.url+"/api/collections/users/auth-with-password", "application/json", bytes.NewReader(body))
	if err != nil {
		w.t.Fatal(err)
	}
	defer res.Body.Close()
	var out struct{ Token string }
	_ = json.NewDecoder(res.Body).Decode(&out)
	return out.Token
}

// do sends a request and checks the status; the answer comes back decoded.
func (p *person) do(want int, method, path string, body any) map[string]any {
	p.w.t.Helper()
	var rd io.Reader
	ct := "application/json"
	switch b := body.(type) {
	case nil:
	case *form:
		b.w.Close()
		rd, ct = &b.buf, b.w.FormDataContentType()
	default:
		raw, _ := json.Marshal(b)
		rd = bytes.NewReader(raw)
	}
	rq, _ := http.NewRequest(method, p.w.url+path, rd)
	rq.Header.Set("Content-Type", ct)
	if p.token != "" {
		rq.Header.Set("Authorization", p.token)
	}
	res, err := http.DefaultClient.Do(rq)
	if err != nil {
		p.w.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode != want {
		p.w.t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.StatusCode, want, raw)
	}
	var out map[string]any
	if json.Unmarshal(raw, &out) != nil {
		var list []any
		if json.Unmarshal(raw, &list) == nil {
			out = map[string]any{"list": list}
		}
	}
	return out
}

type form struct {
	buf bytes.Buffer
	w   *multipart.Writer
}

func newForm(fields map[string]string, file []byte, name string) *form {
	f := &form{}
	f.w = multipart.NewWriter(&f.buf)
	for k, v := range fields {
		_ = f.w.WriteField(k, v)
	}
	if file != nil {
		p, _ := f.w.CreateFormFile("file", name)
		_, _ = p.Write(file)
	}
	return f
}

func (p *person) say(want int, room, text string, extra ...string) map[string]any {
	p.w.t.Helper()
	fields := map[string]string{"kind": "text", "text": text}
	for i := 0; i+1 < len(extra); i += 2 {
		fields[extra[i]] = extra[i+1]
	}
	return p.do(want, "POST", "/api/chat/rooms/"+room+"/messages", newForm(fields, nil, ""))
}

func (p *person) room(id string) map[string]any {
	p.w.t.Helper()
	return p.do(200, "GET", "/api/chat/rooms/"+id, nil)["room"].(map[string]any)
}

type m = map[string]any

func TestGroupLevels(t *testing.T) {
	t.Parallel()
	_, p := start(t)
	owner, admin, ali, sara, reza := p["owner"], p["admin"], p["ali"], p["sara"], p["reza"]

	// Only the owner makes groups, until they let others; only they can.
	g := owner.do(200, "POST", "/api/chat/rooms", m{"name": "g"})["id"].(string)
	owner.do(204, "DELETE", "/api/chat/rooms/"+g, nil)
	for _, x := range []*person{admin, ali} {
		x.do(403, "POST", "/api/chat/rooms", m{"name": "g"})
		x.do(403, "PATCH", "/api/chat/admin/options", m{"group_creators": "member"})
	}
	owner.do(400, "PATCH", "/api/chat/admin/options", m{"group_creators": ""})
	owner.do(200, "PATCH", "/api/chat/admin/options", m{"group_creators": "admin"})
	g = admin.do(200, "POST", "/api/chat/rooms", m{"name": "g"})["id"].(string)
	admin.do(204, "DELETE", "/api/chat/rooms/"+g, nil)
	ali.do(403, "POST", "/api/chat/rooms", m{"name": "g"})
	owner.do(200, "PATCH", "/api/chat/admin/options", m{"group_creators": "member"})
	g = ali.do(200, "POST", "/api/chat/rooms", m{"name": "تیم فروش", "members": []string{sara.id}})["id"].(string)

	// Nobody outside the group gets in, not even the owner of the chat.
	for _, x := range []*person{reza, owner} {
		x.do(404, "GET", "/api/chat/rooms/"+g, nil)
		x.do(404, "GET", "/api/chat/rooms/"+g+"/messages", nil)
		x.say(404, g, "hi")
		x.do(404, "POST", "/api/chat/rooms/"+g+"/typing", nil)
		x.do(404, "DELETE", "/api/chat/rooms/"+g, nil)
	}

	// A plain member manages nothing.
	sara.do(403, "POST", "/api/chat/rooms/"+g+"/members", m{"users": []string{reza.id}})
	sara.do(403, "PATCH", "/api/chat/rooms/"+g, m{"name": "x"})
	sara.do(403, "DELETE", "/api/chat/rooms/"+g+"/members/"+ali.id, nil)
	sara.do(403, "PATCH", "/api/chat/rooms/"+g+"/members/"+sara.id, m{"level": "admin"})

	// A group admin adds and removes members, but not the owner or the levels.
	ali.do(200, "PATCH", "/api/chat/rooms/"+g+"/members/"+sara.id, m{"level": "admin"})
	sara.do(200, "POST", "/api/chat/rooms/"+g+"/members", m{"users": []string{reza.id}})
	sara.do(403, "PATCH", "/api/chat/rooms/"+g+"/members/"+reza.id, m{"level": "admin"})
	sara.do(403, "DELETE", "/api/chat/rooms/"+g+"/members/"+ali.id, nil)
	sara.do(403, "DELETE", "/api/chat/rooms/"+g, nil)

	// Only admins write.
	sara.do(200, "PATCH", "/api/chat/rooms/"+g, m{"admins_only": true})
	reza.say(403, g, "hi")
	sara.say(200, g, "اعلان")

	// The owner leaves: the group goes to the admin.
	ali.do(204, "DELETE", "/api/chat/rooms/"+g+"/members/"+ali.id, nil)
	ali.do(404, "GET", "/api/chat/rooms/"+g, nil)
	if l := sara.room(g)["level"]; l != "owner" {
		t.Fatalf("sara is %v", l)
	}
	sara.do(204, "DELETE", "/api/chat/rooms/"+g+"/members/"+reza.id, nil)
	reza.do(404, "GET", "/api/chat/rooms/"+g, nil)
	sara.do(204, "DELETE", "/api/chat/rooms/"+g+"/members/"+sara.id, nil)
	if n, _ := p["ali"].w.app.CountRecords("rooms"); n != 0 {
		t.Fatalf("%d rooms left", n)
	}
}

func TestMessages(t *testing.T) {
	t.Parallel()
	w, p := start(t)
	ali, sara, reza := p["ali"], p["sara"], p["reza"]
	d := ali.do(200, "POST", "/api/chat/rooms", m{"user": sara.id})["id"].(string)
	if again := sara.do(200, "POST", "/api/chat/rooms", m{"user": ali.id})["id"]; again != d {
		t.Fatal("two direct chats for one pair")
	}
	first := ali.say(200, d, "سلام", "nonce", "n1")
	if twice := ali.say(200, d, "سلام", "nonce", "n1"); twice["id"] != first["id"] {
		t.Fatal("a retry made a second message")
	}
	reply := sara.say(200, d, "علیک", "reply_to", first["id"].(string))
	if reply["reply"].(m)["text"] != "سلام" || reply["seq"].(float64) != 2 {
		t.Fatalf("%v", reply)
	}

	// Unread and seen.
	if r := ali.room(d); r["last_seq"].(float64) != 2 || r["read_seq"].(float64) != 1 || r["seen_seq"].(float64) != 2 {
		t.Fatalf("%v", r)
	}
	ali.do(204, "POST", "/api/chat/rooms/"+d+"/read", m{"seq": 99})
	if r := sara.room(d); r["seen_seq"].(float64) != 2 {
		t.Fatalf("%v", r)
	}

	// Editing and deleting are the sender's.
	id := first["id"].(string)
	sara.do(403, "PATCH", "/api/chat/messages/"+id, m{"text": "x"})
	sara.do(403, "DELETE", "/api/chat/messages/"+id, nil)
	reza.do(404, "DELETE", "/api/chat/messages/"+id, nil)
	if e := ali.do(200, "PATCH", "/api/chat/messages/"+id, m{"text": "سلام!"}); e["edited"] != true {
		t.Fatalf("%v", e)
	}
	if e := ali.do(200, "DELETE", "/api/chat/messages/"+id, nil); e["text"] != "" || e["deleted"] != true {
		t.Fatalf("%v", e)
	}
	ali.do(404, "PATCH", "/api/chat/messages/"+id, m{"text": "back"})

	// Pages.
	for i := range 60 {
		ali.say(200, d, fmt.Sprint(i))
	}
	page := ali.do(200, "GET", "/api/chat/rooms/"+d+"/messages", nil)
	ms := page["messages"].([]any)
	if len(ms) != 50 || page["more"] != true || ms[49].(m)["text"] != "59" {
		t.Fatalf("%d", len(ms))
	}
	older := ali.do(200, "GET", fmt.Sprintf("/api/chat/rooms/%s/messages?before=%v", d, ms[0].(m)["seq"]), nil)
	if len(older["messages"].([]any)) != 12 {
		t.Fatalf("%d older", len(older["messages"].([]any)))
	}

	// PocketBase's own API gives nothing away.
	for _, path := range []string{"users", "rooms", "members", "messages", "invites", "options"} {
		reza.do(403, "GET", "/api/collections/"+path+"/records", nil)
		reza.do(403, "POST", "/api/collections/"+path+"/records", m{})
	}
	reza.do(403, "GET", "/api/collections/users/records/"+ali.id, nil)
	reza.do(404, "GET", "/api/collections/messages/records/"+ms[0].(m)["id"].(string), nil)
	_ = w
}

func TestFiles(t *testing.T) {
	t.Parallel()
	w, p := start(t)
	ali, sara, reza := p["ali"], p["sara"], p["reza"]
	d := ali.do(200, "POST", "/api/chat/rooms", m{"user": sara.id})["id"].(string)
	send := "/api/chat/rooms/" + d + "/messages"
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89")

	ali.do(400, "POST", send, newForm(m2("kind", "image"), []byte("<html>"), "a.png"))
	ali.do(400, "POST", send, newForm(m2("kind", "voice"), png, "voice"))
	ali.do(400, "POST", send, newForm(m2("kind", "image"), nil, ""))
	img := ali.do(200, "POST", send, newForm(m2("kind", "image", "width", "1"), png, "a.png"))
	html := ali.do(200, "POST", send, newForm(m2("kind", "file"), []byte("<html><script>1</script>"), "صورت‌حساب.html"))
	if html["file_name"] != "صورت‌حساب.html" {
		t.Fatalf("%v", html["file_name"])
	}

	get := func(x *person, msg m) *http.Response {
		token := ""
		if x != nil {
			token = x.do(200, "POST", "/api/files/token", nil)["token"].(string)
		}
		res, err := http.Get(fmt.Sprintf("%s/api/files/messages/%s/%s?token=%s", w.url, msg["id"], msg["file"], token))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	if r := get(sara, img); r.StatusCode != 200 {
		t.Fatal(r.Status)
	}
	if r := get(reza, img); r.StatusCode != 404 {
		t.Fatal("an outsider got the file")
	}
	if r := get(nil, img); r.StatusCode != 404 {
		t.Fatal("a guest got the file")
	}
	if r := get(sara, html); !strings.HasPrefix(r.Header.Get("Content-Disposition"), "attachment") {
		t.Fatal("an uploaded page opens in the browser")
	}
	ali.do(200, "DELETE", "/api/chat/messages/"+img["id"].(string), nil)
	if r := get(sara, img); r.StatusCode != 404 {
		t.Fatal("the file of a deleted message is still there")
	}
}

func m2(kv ...string) map[string]string {
	out := map[string]string{}
	for i := 0; i < len(kv); i += 2 {
		out[kv[i]] = kv[i+1]
	}
	return out
}

func TestPeople(t *testing.T) {
	t.Parallel()
	w, p := start(t)
	owner, admin, ali, sara := p["owner"], p["admin"], p["ali"], p["sara"]
	guest := &person{w: w}

	ali.do(403, "GET", "/api/chat/admin/users", nil)
	guest.do(401, "GET", "/api/chat/state", nil)

	// An admin makes and changes members only.
	admin.do(403, "POST", "/api/chat/admin/users", m{"username": "x1x", "name": "x", "password": "password1", "level": "admin"})
	admin.do(200, "POST", "/api/chat/admin/users", m{"username": "Nima", "name": "نیما", "password": "password1", "level": "member"})
	if w.login("nima", "password1") == "" {
		t.Fatal("nima can't sign in")
	}
	admin.do(400, "POST", "/api/chat/admin/users", m{"username": "nima", "name": "نیما", "password": "password1", "level": "member"})
	admin.do(403, "PATCH", "/api/chat/admin/users/"+owner.id, m{"password": "password2"})
	admin.do(403, "PATCH", "/api/chat/admin/users/"+ali.id, m{"level": "admin"})
	admin.do(400, "PATCH", "/api/chat/admin/users/"+admin.id, m{"level": "owner"})
	owner.do(200, "PATCH", "/api/chat/admin/users/"+ali.id, m{"level": "admin"})
	owner.do(200, "PATCH", "/api/chat/admin/users/"+ali.id, m{"level": "member"})

	// Members who may not write to each other don't see each other.
	owner.do(200, "PATCH", "/api/chat/admin/options", m{"members_can_dm": false})
	ali.do(403, "POST", "/api/chat/rooms", m{"user": sara.id})
	ali.do(200, "POST", "/api/chat/rooms", m{"user": admin.id})
	if n := len(ali.do(200, "GET", "/api/chat/state", nil)["people"].([]any)); n != 2 {
		t.Fatalf("ali sees %d people", n)
	}

	// The logo is the owner's to set, and guests see it.
	logo := func(body string) *form {
		f := newForm(nil, nil, "")
		for _, k := range []string{"logo", "icon"} {
			p, _ := f.w.CreateFormFile(k, k+".png")
			_, _ = p.Write([]byte(body))
		}
		return f
	}
	png := "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
	admin.do(403, "POST", "/api/chat/admin/logo", logo(png))
	owner.do(400, "POST", "/api/chat/admin/logo", logo("<svg/>"))
	owner.do(200, "POST", "/api/chat/admin/logo", logo(png))
	address, _ := guest.do(200, "GET", "/api/chat/info", nil)["logo"].(string)
	guest.do(200, "GET", address, nil)
	owner.do(200, "DELETE", "/api/chat/admin/logo", nil)
	if l := guest.do(200, "GET", "/api/chat/info", nil)["logo"]; l != "" {
		t.Fatalf("still a logo: %v", l)
	}

	// Blocking ends the sessions.
	admin.do(200, "PATCH", "/api/chat/admin/users/"+ali.id, m{"blocked": true})
	ali.do(401, "GET", "/api/chat/state", nil)
	if w.login("ali", "password1") != "" {
		t.Fatal("a blocked user signed in")
	}

	// A password change too.
	sara.do(400, "POST", "/api/chat/me/password", m{"old": "nope", "new": "password2"})
	sara.do(204, "POST", "/api/chat/me/password", m{"old": "password1", "new": "password2"})
	sara.do(401, "GET", "/api/chat/state", nil)
}

func TestInvites(t *testing.T) {
	t.Parallel()
	w, p := start(t)
	owner, admin, ali := p["owner"], p["admin"], p["ali"]
	guest := &person{w: w}
	p["owner"].do(200, "PATCH", "/api/chat/admin/options", m{"group_creators": "admin"})
	g := admin.do(200, "POST", "/api/chat/rooms", m{"name": "همکاران"})["id"].(string)

	admin.do(403, "POST", "/api/chat/admin/invites", m{"level": "admin", "uses": 1, "days": 1})
	owner.do(403, "POST", "/api/chat/admin/invites", m{"level": "member", "room": g, "uses": 1, "days": 1})
	code := admin.do(200, "POST", "/api/chat/admin/invites", m{"level": "member", "room": g, "uses": 2, "days": 1})["code"].(string)
	if i := guest.do(200, "GET", "/api/chat/invites/"+code, nil); i["room"] != "همکاران" {
		t.Fatalf("%v", i)
	}

	// A refused account doesn't use the link up.
	guest.do(400, "POST", "/api/chat/join", m{"code": code, "username": "ali", "name": "x", "password": "password1"})
	guest.do(400, "POST", "/api/chat/join", m{"code": "nope", "username": "zed", "name": "x", "password": "password1"})
	guest.do(204, "POST", "/api/chat/join", m{"code": code, "username": "zed", "name": "زد", "password": "password1", "level": "owner"})
	zed := &person{w: w, token: w.login("zed", "password1")}
	if s := zed.do(200, "GET", "/api/chat/state", nil); s["me"].(m)["level"] != "member" || len(s["rooms"].([]any)) != 1 {
		t.Fatalf("%v", s)
	}
	zed.do(200, "POST", "/api/chat/invites/"+code+"/accept", nil) // already in: free
	ali.do(200, "POST", "/api/chat/invites/"+code+"/accept", nil)
	ali.room(g)
	guest.do(404, "GET", "/api/chat/invites/"+code, nil) // used up

	// An admin who is blocked takes their links along, and never sees admin links.
	code = admin.do(200, "POST", "/api/chat/admin/invites", m{"level": "member", "uses": 5, "days": 1})["code"].(string)
	owner.do(200, "POST", "/api/chat/admin/invites", m{"level": "admin", "uses": 5, "days": 1})
	if n := len(admin.do(200, "GET", "/api/chat/admin/invites", nil)["list"].([]any)); n != 1 {
		t.Fatalf("the admin sees %d links", n)
	}
	owner.do(200, "PATCH", "/api/chat/admin/users/"+admin.id, m{"blocked": true})
	guest.do(404, "GET", "/api/chat/invites/"+code, nil)
}

// listen opens the live connection as the page does.
func (p *person) listen() chan m {
	p.w.t.Helper()
	res, err := http.Get(p.w.url + "/api/realtime")
	if err != nil {
		p.w.t.Fatal(err)
	}
	events := make(chan m, 100)
	ids := make(chan string, 1)
	go func() {
		defer res.Body.Close()
		defer close(events)
		rd := bufio.NewReader(res.Body)
		for {
			line, err := rd.ReadString('\n')
			if err != nil {
				return
			}
			if data, ok := strings.CutPrefix(line, "data:"); ok {
				var ev m
				_ = json.Unmarshal([]byte(data), &ev)
				if id, ok := ev["clientId"].(string); ok {
					ids <- id
				} else {
					events <- ev
				}
			}
		}
	}()
	p.do(204, "POST", "/api/realtime", m{"clientId": <-ids, "subscriptions": []string{topic}})
	return events
}

func next(t *testing.T, ch chan m, kind string) m {
	t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case ev, ok := <-ch:
			if !ok {
				t.Fatalf("closed while waiting for %q", kind)
			}
			if ev["type"] == kind {
				return ev
			}
		case <-timeout:
			t.Fatalf("no %q event", kind)
		}
	}
}

func TestLive(t *testing.T) {
	t.Parallel()
	_, p := start(t)
	owner, ali, sara, reza := p["owner"], p["ali"], p["sara"], p["reza"]
	a, r := ali.listen(), reza.listen()
	d := ali.do(200, "POST", "/api/chat/rooms", m{"user": sara.id})["id"].(string)
	s := sara.listen()
	if ev := next(t, a, "presence"); ev["online"] != true {
		t.Fatalf("%v", ev)
	}
	for i := range 20 {
		ali.say(200, d, fmt.Sprint(i))
	}
	for i := range 20 { // all of them, in order
		if ev := next(t, s, "message"); ev["message"].(m)["text"] != fmt.Sprint(i) {
			t.Fatalf("%d: %v", i, ev)
		}
	}
	sara.do(204, "POST", "/api/chat/rooms/"+d+"/read", m{"seq": 20})
	if ev := next(t, a, "read"); ev["seq"].(float64) != 20 {
		t.Fatalf("%v", ev)
	}
	sara.do(204, "POST", "/api/chat/rooms/"+d+"/typing", nil)
	next(t, a, "typing")

	// Reza isn't in the room and heard nothing of it.
	for len(r) > 0 {
		if ev := <-r; ev["type"] != "presence" && ev["type"] != "refresh" {
			t.Fatalf("reza heard %v", ev)
		}
	}
	// A blocked user's connection ends.
	owner.do(200, "PATCH", "/api/chat/admin/users/"+sara.id, m{"blocked": true})
	deadline := time.After(3 * time.Second)
	for {
		select {
		case _, ok := <-s:
			if !ok {
				return
			}
		case <-deadline:
			t.Fatal("the blocked user is still connected")
		}
	}
}
