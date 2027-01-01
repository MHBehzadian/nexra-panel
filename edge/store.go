package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"time"

	bolt "go.etcd.io/bbolt"
)

// Everything the chat keeps is encrypted with one key (AES-256-GCM), made on
// first start and kept next to the data, readable by root only.
func loadOrCreateKey(dir string) ([]byte, error) {
	path := filepath.Join(dir, "secret.key")
	if b, err := os.ReadFile(path); err == nil {
		k, err := hex.DecodeString(string(b))
		if err == nil && len(k) == 32 {
			return k, nil
		}
		return nil, fmt.Errorf("%s is damaged", path)
	}
	k := make([]byte, 32)
	if _, err := rand.Read(k); err != nil {
		return nil, err
	}
	return k, os.WriteFile(path, []byte(hex.EncodeToString(k)), 0o600)
}

type sealer struct{ aead cipher.AEAD }

func newSealer(key []byte) (*sealer, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &sealer{aead: aead}, nil
}

func (s *sealer) seal(plain []byte) []byte {
	nonce := make([]byte, s.aead.NonceSize())
	_, _ = rand.Read(nonce)
	return s.aead.Seal(nonce, nonce, plain, nil)
}

func (s *sealer) open(data []byte) ([]byte, error) {
	n := s.aead.NonceSize()
	if len(data) < n {
		return nil, errors.New("short ciphertext")
	}
	return s.aead.Open(nil, data[:n], data[n:], nil)
}

// Message is one chat message. Conv is always the admin's username: each
// admin has one conversation with support.
type Message struct {
	ID        uint64    `json:"id"`
	Conv      string    `json:"conv"`
	From      string    `json:"from"` // "admin" or "support"
	Sender    string    `json:"sender"`
	Kind      string    `json:"kind"` // "text", "image" or "voice"
	Text      string    `json:"text,omitempty"`
	Media     string    `json:"media,omitempty"`
	Mime      string    `json:"mime,omitempty"`
	Size      int64     `json:"size,omitempty"`
	Duration  float64   `json:"duration,omitempty"`
	Broadcast bool      `json:"broadcast,omitempty"`
	At        time.Time `json:"at"`
}

type Conv struct {
	Username      string    `json:"username"`
	LastAt        time.Time `json:"last_at"`
	LastID        uint64    `json:"last_id"`
	LastFrom      string    `json:"last_from"`
	LastKind      string    `json:"last_kind"`
	LastText      string    `json:"last_text"`
	UnreadAdmin   int       `json:"unread_admin"`   // support's messages the admin hasn't seen
	UnreadSupport int       `json:"unread_support"` // the admin's messages support hasn't seen
	ReadByAdmin   uint64    `json:"read_by_admin"`
	ReadBySupport uint64    `json:"read_by_support"`
}

type Store struct {
	db    *bolt.DB
	s     *sealer
	media string
}

var (
	bConvs = []byte("convs")
	bMedia = []byte("media")
	bSeq   = []byte("seq")
)

func msgBucket(conv string) []byte { return []byte("msgs:" + conv) }

func openStore(dir string, key []byte) (*Store, error) {
	s, err := newSealer(key)
	if err != nil {
		return nil, err
	}
	db, err := bolt.Open(filepath.Join(dir, "chat.db"), 0o600, &bolt.Options{Timeout: 5 * time.Second})
	if err != nil {
		return nil, err
	}
	err = db.Update(func(tx *bolt.Tx) error {
		for _, b := range [][]byte{bConvs, bMedia, bSeq} {
			if _, err := tx.CreateBucketIfNotExists(b); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	media := filepath.Join(dir, "media")
	if err := os.MkdirAll(media, 0o700); err != nil {
		return nil, err
	}
	return &Store{db: db, s: s, media: media}, nil
}

func (st *Store) Close() error { return st.db.Close() }

func u64(v uint64) []byte {
	b := make([]byte, 8)
	binary.BigEndian.PutUint64(b, v)
	return b
}

func (st *Store) putJSON(b *bolt.Bucket, k []byte, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return b.Put(k, st.s.seal(raw))
}

func (st *Store) getJSON(raw []byte, v any) error {
	plain, err := st.s.open(raw)
	if err != nil {
		return err
	}
	return json.Unmarshal(plain, v)
}

func (st *Store) conv(tx *bolt.Tx, username string) Conv {
	c := Conv{Username: username}
	if raw := tx.Bucket(bConvs).Get([]byte(username)); raw != nil {
		_ = st.getJSON(raw, &c)
	}
	return c
}

func preview(m *Message) string {
	switch m.Kind {
	case "image":
		return "🖼 تصویر"
	case "voice":
		return "🎤 پیام صوتی"
	}
	r := []rune(m.Text)
	if len(r) > 80 {
		return string(r[:80]) + "…"
	}
	return m.Text
}

// Add stores a message and returns it with its id, and the conversation as
// it now stands.
func (st *Store) Add(m Message) (Message, Conv, error) {
	var c Conv
	err := st.db.Update(func(tx *bolt.Tx) error {
		id, err := tx.Bucket(bSeq).NextSequence()
		if err != nil {
			return err
		}
		m.ID = id
		if m.At.IsZero() {
			m.At = time.Now().UTC()
		}
		mb, err := tx.CreateBucketIfNotExists(msgBucket(m.Conv))
		if err != nil {
			return err
		}
		if err := st.putJSON(mb, u64(id), m); err != nil {
			return err
		}
		if m.Media != "" {
			if err := tx.Bucket(bMedia).Put([]byte(m.Media), []byte(m.Conv)); err != nil {
				return err
			}
		}
		c = st.conv(tx, m.Conv)
		c.LastAt, c.LastID, c.LastFrom, c.LastKind, c.LastText = m.At, m.ID, m.From, m.Kind, preview(&m)
		if m.From == "admin" {
			c.UnreadSupport++
			c.ReadByAdmin = m.ID
		} else {
			c.UnreadAdmin++
			c.ReadBySupport = m.ID
		}
		return st.putJSON(tx.Bucket(bConvs), []byte(m.Conv), c)
	})
	return m, c, err
}

// Messages returns up to limit messages of a conversation, oldest first,
// all older than before (0 = the newest).
func (st *Store) Messages(conv string, before uint64, limit int) ([]Message, error) {
	out := []Message{}
	err := st.db.View(func(tx *bolt.Tx) error {
		mb := tx.Bucket(msgBucket(conv))
		if mb == nil {
			return nil
		}
		cur := mb.Cursor()
		var k, v []byte
		if before == 0 {
			k, v = cur.Last()
		} else {
			k, v = cur.Seek(u64(before))
			if k == nil {
				k, v = cur.Last()
			} else {
				k, v = cur.Prev()
			}
		}
		for ; k != nil && len(out) < limit; k, v = cur.Prev() {
			if before != 0 && binary.BigEndian.Uint64(k) >= before {
				continue
			}
			var m Message
			if st.getJSON(v, &m) == nil {
				out = append(out, m)
			}
		}
		return nil
	})
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, err
}

func (st *Store) Conv(username string) Conv {
	var c Conv
	_ = st.db.View(func(tx *bolt.Tx) error {
		c = st.conv(tx, username)
		return nil
	})
	return c
}

func (st *Store) Convs() []Conv {
	out := []Conv{}
	_ = st.db.View(func(tx *bolt.Tx) error {
		return tx.Bucket(bConvs).ForEach(func(k, v []byte) error {
			var c Conv
			if st.getJSON(v, &c) == nil {
				out = append(out, c)
			}
			return nil
		})
	})
	sort.Slice(out, func(i, j int) bool { return out[i].LastAt.After(out[j].LastAt) })
	return out
}

// MarkRead records that one side has seen the conversation.
func (st *Store) MarkRead(conv, side string) (Conv, bool, error) {
	var c Conv
	changed := false
	err := st.db.Update(func(tx *bolt.Tx) error {
		c = st.conv(tx, conv)
		if side == "admin" && (c.UnreadAdmin != 0 || c.ReadByAdmin != c.LastID) {
			c.UnreadAdmin, c.ReadByAdmin, changed = 0, c.LastID, true
		}
		if side == "support" && (c.UnreadSupport != 0 || c.ReadBySupport != c.LastID) {
			c.UnreadSupport, c.ReadBySupport, changed = 0, c.LastID, true
		}
		if !changed || c.LastID == 0 {
			return nil
		}
		return st.putJSON(tx.Bucket(bConvs), []byte(conv), c)
	})
	return c, changed, err
}

func (st *Store) MediaConv(id string) string {
	var conv string
	_ = st.db.View(func(tx *bolt.Tx) error {
		conv = string(tx.Bucket(bMedia).Get([]byte(id)))
		return nil
	})
	return conv
}

func (st *Store) SaveMedia(data []byte) (string, error) {
	idb := make([]byte, 16)
	if _, err := rand.Read(idb); err != nil {
		return "", err
	}
	id := hex.EncodeToString(idb)
	return id, os.WriteFile(filepath.Join(st.media, id+".bin"), st.s.seal(data), 0o600)
}

func (st *Store) ReadMedia(id string) ([]byte, error) {
	if len(id) != 32 {
		return nil, os.ErrNotExist
	}
	if _, err := hex.DecodeString(id); err != nil {
		return nil, os.ErrNotExist
	}
	f, err := os.Open(filepath.Join(st.media, id+".bin"))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, 64<<20))
	if err != nil {
		return nil, err
	}
	return st.s.open(raw)
}
