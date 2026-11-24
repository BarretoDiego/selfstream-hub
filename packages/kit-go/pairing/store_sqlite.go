//go:build sqlite

package pairing

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	_ "modernc.org/sqlite"
)

// SQLiteStore persists paired devices in a pure-Go (no CGO) SQLite database via modernc.org/sqlite.
// Enable with `go build -tags sqlite` or `go test -tags sqlite ./...`.
type SQLiteStore struct {
	path string
	db   *sql.DB
	mu   sync.Mutex
}

// NewSQLiteStore opens (or creates) a SQLite database at path with mode 0600 and initializes its schema.
func NewSQLiteStore(path string) (*SQLiteStore, error) {
	if path != ":memory:" {
		dir := filepath.Dir(path)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return nil, fmt.Errorf("mkdir %s: %w", dir, err)
		}
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	const schema = `
CREATE TABLE IF NOT EXISTS paired_devices (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	platform TEXT,
	role TEXT NOT NULL,
	user_json TEXT,
	created_at TEXT NOT NULL,
	last_seen_at TEXT,
	tailnet_node_id TEXT,
	token_hash TEXT NOT NULL
);`
	if _, err := db.Exec(schema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}
	if path != ":memory:" {
		_ = os.Chmod(path, 0o600)
	}
	return &SQLiteStore{path: path, db: db}, nil
}

// Close closes the underlying SQLite connection.
func (s *SQLiteStore) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.db.Close()
}

// Load returns all paired devices stored in SQLite.
func (s *SQLiteStore) Load() ([]StoredDevice, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	rows, err := s.db.Query(`
		SELECT id, name, COALESCE(platform, ''), role, COALESCE(user_json, ''),
		       created_at, COALESCE(last_seen_at, ''), COALESCE(tailnet_node_id, ''), token_hash
		FROM paired_devices
		ORDER BY rowid ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]StoredDevice, 0)
	for rows.Next() {
		var d StoredDevice
		var roleStr, userJSON string
		if err := rows.Scan(
			&d.ID, &d.Name, &d.Platform, &roleStr, &userJSON,
			&d.CreatedAt, &d.LastSeenAt, &d.TailnetNodeID, &d.TokenHash,
		); err != nil {
			return nil, err
		}
		d.Role = DeviceRole(roleStr)
		if userJSON != "" {
			var u PairedUserInfo
			if err := json.Unmarshal([]byte(userJSON), &u); err == nil {
				d.User = &u
			}
		}
		if d.ID != "" && d.TokenHash != "" && (d.Role == RoleOwner || d.Role == RoleFriend) {
			out = append(out, d)
		}
	}
	return out, rows.Err()
}

// Save atomically replaces the paired_devices table contents inside a transaction.
func (s *SQLiteStore) Save(devices []StoredDevice) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`DELETE FROM paired_devices`); err != nil {
		return err
	}
	stmt, err := tx.Prepare(`
		INSERT INTO paired_devices
			(id, name, platform, role, user_json, created_at, last_seen_at, tailnet_node_id, token_hash)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	for _, d := range devices {
		var userJSON string
		if d.User != nil {
			b, err := json.Marshal(d.User)
			if err != nil {
				return err
			}
			userJSON = string(b)
		}
		if _, err := stmt.Exec(
			d.ID, d.Name, d.Platform, string(d.Role), userJSON,
			d.CreatedAt, d.LastSeenAt, d.TailnetNodeID, d.TokenHash,
		); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if s.path != ":memory:" {
		_ = os.Chmod(s.path, 0o600)
	}
	return nil
}
