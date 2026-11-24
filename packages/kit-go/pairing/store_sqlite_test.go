//go:build sqlite

package pairing_test

import (
	"path/filepath"
	"testing"

	"github.com/selfstream-hub/kit-go/pairing"
)

func TestSQLiteStoreRoundTrip(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "devices.db")
	store, err := pairing.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer store.Close()

	srv, err := pairing.NewServer(pairing.ServerOptions{Store: store})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	sec, err := srv.CreateSecret()
	if err != nil {
		t.Fatalf("CreateSecret: %v", err)
	}
	claim, err := srv.Claim(pairing.ClaimInput{
		Secret:   sec.Secret,
		Device:   "SQLite Device",
		Platform: "linux",
		Nonce:    "0123456789abcdef",
	})
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	dev, err := srv.Approve(claim.RequestID, pairing.ApproveOptions{
		Role: pairing.RoleOwner,
		User: &pairing.PairedUserInfo{ID: "u1", Username: "diego"},
	})
	if err != nil {
		t.Fatalf("Approve: %v", err)
	}
	poll, err := srv.Poll(claim.RequestID, sec.Secret)
	if err != nil || poll.Token == "" {
		t.Fatalf("Poll: %+v, %v", poll, err)
	}

	// Re-open in a new server backed by the same SQLite store
	srv2, err := pairing.NewServer(pairing.ServerOptions{Store: store})
	if err != nil {
		t.Fatalf("NewServer reload: %v", err)
	}
	authed := srv2.AuthenticateToken(poll.Token)
	if authed == nil || authed.ID != dev.ID || authed.User == nil || authed.User.Username != "diego" {
		t.Fatalf("AuthenticateToken after SQLite reload failed: %+v", authed)
	}
}
