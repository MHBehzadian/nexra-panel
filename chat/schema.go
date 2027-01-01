package main

import (
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

// The levels a user can have in the whole chat, and a member in one group.
const (
	levelOwner  = "owner"
	levelAdmin  = "admin"
	levelMember = "member"
)

const maxFileSize = 20 << 20

// PocketBase keeps the data: this is the schema, applied on the first start.
// Every collection is closed to PocketBase's own record API (nil rules); the
// routes in this package are the only way in, so who may do what is decided in
// one place. The one exception is messages' view rule, which PocketBase uses
// to decide who may download a message's file.
func init() {
	core.AppMigrations.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		users.ListRule, users.ViewRule, users.CreateRule, users.UpdateRule, users.DeleteRule = nil, nil, nil, nil, nil
		users.Fields.RemoveByName("avatar")
		users.Fields.Add(
			&core.EmailField{Name: "email", System: true}, // no email needed here
			&core.TextField{Name: "username", Required: true, Min: 3, Max: 32, Pattern: `^[a-z0-9_.]+$`},
			&core.TextField{Name: "name", Required: true, Max: 60},
			&core.SelectField{Name: "level", Required: true, MaxSelect: 1, Values: []string{levelOwner, levelAdmin, levelMember}},
			&core.BoolField{Name: "blocked"},
			&core.DateField{Name: "last_seen"},
		)
		users.AddIndex("idx_users_username", true, "username", "")
		users.OAuth2.MappedFields.AvatarURL = ""
		users.PasswordAuth.IdentityFields = []string{"username"}
		users.AuthRule = types.Pointer("blocked = false")
		users.AuthAlert.Enabled = false
		users.AuthToken.Duration = 60 * 60 * 24 * 30
		users.FileToken.Duration = 60 * 60 * 12
		if err := app.Save(users); err != nil {
			return err
		}

		created := &core.AutodateField{Name: "created", OnCreate: true}

		rooms := core.NewBaseCollection("rooms")
		rooms.Fields.Add(
			&core.SelectField{Name: "type", Required: true, MaxSelect: 1, Values: []string{"direct", "group"}},
			&core.TextField{Name: "name", Max: 80},
			// The two user ids of a direct chat, sorted: one chat for each pair.
			&core.TextField{Name: "pair", Max: 64},
			&core.BoolField{Name: "admins_only"},
			&core.NumberField{Name: "last_seq", OnlyInt: true},
			&core.DateField{Name: "last_at"},
			created,
		)
		rooms.AddIndex("idx_rooms_pair", true, "pair", "pair != ''")
		if err := app.Save(rooms); err != nil {
			return err
		}

		members := core.NewBaseCollection("members")
		members.Fields.Add(
			&core.RelationField{Name: "room", Required: true, MaxSelect: 1, CollectionId: rooms.Id, CascadeDelete: true},
			&core.RelationField{Name: "user", Required: true, MaxSelect: 1, CollectionId: users.Id, CascadeDelete: true},
			&core.SelectField{Name: "level", Required: true, MaxSelect: 1, Values: []string{levelOwner, levelAdmin, levelMember}},
			&core.NumberField{Name: "read_seq", OnlyInt: true},
			created,
		)
		members.AddIndex("idx_members_room_user", true, "room, user", "")
		members.AddIndex("idx_members_user", false, "user", "")
		if err := app.Save(members); err != nil {
			return err
		}

		messages := core.NewBaseCollection("messages")
		messages.ViewRule = types.Pointer("@request.auth.blocked = false && room.members_via_room.user ?= @request.auth.id")
		messages.Fields.Add(
			&core.RelationField{Name: "room", Required: true, MaxSelect: 1, CollectionId: rooms.Id, CascadeDelete: true},
			// Empty on the group's own notes ("... was added").
			&core.RelationField{Name: "sender", MaxSelect: 1, CollectionId: users.Id},
			// Counts up by one in each room: the order, and what "read up to" means.
			&core.NumberField{Name: "seq", OnlyInt: true, Required: true},
			&core.SelectField{Name: "kind", Required: true, MaxSelect: 1, Values: []string{"text", "image", "voice", "file", "note"}},
			&core.TextField{Name: "text", Max: 8000},
			&core.FileField{Name: "file", MaxSelect: 1, MaxSize: maxFileSize, Protected: true, Thumbs: []string{"800x0"}},
			&core.TextField{Name: "file_name", Max: 200},
			&core.NumberField{Name: "file_size", OnlyInt: true},
			&core.NumberField{Name: "duration"},
			&core.NumberField{Name: "width", OnlyInt: true},
			&core.NumberField{Name: "height", OnlyInt: true},
			&core.TextField{Name: "reply_to", Max: 20},
			&core.BoolField{Name: "edited"},
			&core.BoolField{Name: "deleted"},
			// Set by the sender's page, so a retry after a lost answer is not a second message.
			&core.TextField{Name: "nonce", Max: 40},
			created,
		)
		messages.AddIndex("idx_messages_room_seq", true, "room, seq", "")
		messages.AddIndex("idx_messages_nonce", true, "sender, nonce", "nonce != ''")
		if err := app.Save(messages); err != nil {
			return err
		}

		invites := core.NewBaseCollection("invites")
		invites.Fields.Add(
			&core.TextField{Name: "code", Required: true, Max: 40},
			&core.RelationField{Name: "room", MaxSelect: 1, CollectionId: rooms.Id, CascadeDelete: true},
			&core.SelectField{Name: "level", Required: true, MaxSelect: 1, Values: []string{levelAdmin, levelMember}},
			&core.NumberField{Name: "uses_left", OnlyInt: true},
			&core.DateField{Name: "expires", Required: true},
			&core.RelationField{Name: "creator", MaxSelect: 1, CollectionId: users.Id, CascadeDelete: true},
			created,
		)
		invites.AddIndex("idx_invites_code", true, "code", "")
		if err := app.Save(invites); err != nil {
			return err
		}

		options := core.NewBaseCollection("options")
		options.Fields.Add(
			&core.TextField{Name: "title", Required: true, Max: 40},
			&core.BoolField{Name: "members_can_dm"},
			// Who makes groups: the owner alone, the admins too, or everybody.
			&core.SelectField{Name: "group_creators", Required: true, MaxSelect: 1, Values: []string{levelOwner, levelAdmin, levelMember}},
			// The owner's logo for the sign-in page, and the same one squared for
			// the browser tab and the home screen. Not protected: guests see them.
			&core.FileField{Name: "logo", MaxSelect: 1, MaxSize: 2 << 20, MimeTypes: []string{"image/png"}},
			&core.FileField{Name: "icon", MaxSelect: 1, MaxSize: 2 << 20, MimeTypes: []string{"image/png"}},
		)
		if err := app.Save(options); err != nil {
			return err
		}
		first := core.NewRecord(options)
		first.Set("title", "Nexra Chat")
		first.Set("members_can_dm", true)
		first.Set("group_creators", levelOwner)
		if err := app.Save(first); err != nil {
			return err
		}

		s := app.Settings()
		s.Meta.AppName = "Nexra Chat"
		s.Logs.MaxDays = 3
		s.Backups.Cron = "30 1 * * *"
		s.Backups.CronMaxKeep = 3
		s.RateLimits.Enabled = true
		s.RateLimits.Rules = []core.RateLimitRule{
			{Label: "*:auth", MaxRequests: 6, Duration: 20},
			{Label: "/api/chat/join", MaxRequests: 10, Duration: 60},
			{Label: "/api/", MaxRequests: 600, Duration: 10},
		}
		return app.Save(s)
	}, nil, "1767225600_chat.go")
}
