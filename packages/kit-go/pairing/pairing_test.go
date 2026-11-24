package pairing_test

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/selfstream-hub/kit-go/pairing"
)

type pairingFixtures struct {
	VerificationCodes []struct {
		ID                string `json:"id"`
		Secret            string `json:"secret"`
		Nonce             string `json:"nonce"`
		ExpectedCode      string `json:"expectedCode"`
		ExpectedFormatted string `json:"expectedFormatted"`
	} `json:"verificationCodes"`
	InvalidVerificationInputs []struct {
		ID     string `json:"id"`
		Secret string `json:"secret"`
		Nonce  string `json:"nonce"`
		Reason string `json:"reason"`
	} `json:"invalidVerificationInputs"`
	TokenHashing struct {
		Token          string `json:"token"`
		ExpectedSHA256 string `json:"expectedSha256"`
	} `json:"tokenHashing"`
	CertFingerprint struct {
		DerHex          string `json:"derHex"`
		DerBase64       string `json:"derBase64"`
		ExpectedSHA256  string `json:"expectedSha256"`
		ColonUpperInput string `json:"colonUpperInput"`
	} `json:"certFingerprint"`
	QRURIs struct {
		Valid []struct {
			ID       string `json:"id"`
			URI      string `json:"uri"`
			Expected struct {
				Scheme  string   `json:"scheme"`
				Version int      `json:"version"`
				Name    string   `json:"name"`
				Pair    string   `json:"pair"`
				URLs    []string `json:"urls"`
				FP      string   `json:"fp"`
			} `json:"expected"`
		} `json:"valid"`
		Invalid []struct {
			ID     string `json:"id"`
			URI    string `json:"uri"`
			Reason string `json:"reason"`
		} `json:"invalid"`
	} `json:"qrUris"`
	TLSRoutes []struct {
		URL                 string `json:"url"`
		MeshDNSSuffix       string `json:"meshDnsSuffix"`
		ExpectedKind        string `json:"expectedKind"`
		ExpectedPolicy      string `json:"expectedPolicy"`
		RequiresFingerprint bool   `json:"requiresFingerprint"`
		Priority            int    `json:"priority"`
	} `json:"tlsRoutes"`
}

func loadPairingFixtures(t *testing.T) pairingFixtures {
	t.Helper()
	path := filepath.Join("..", "..", "suite-kit", "conformance", "fixtures", "pairing-vectors.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read fixtures %s: %v", path, err)
	}
	var f pairingFixtures
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatalf("unmarshal fixtures: %v", err)
	}
	return f
}

func TestPairingVectorFixtures(t *testing.T) {
	f := loadPairingFixtures(t)

	// Mandatory test vector check
	code, err := pairing.ComputeVerificationCode(pairing.TestVector.Secret, pairing.TestVector.Nonce)
	if err != nil || code != pairing.TestVector.ExpectedCode {
		t.Fatalf("mandatory vector failed: got (%q, %v), want %q", code, err, pairing.TestVector.ExpectedCode)
	}

	for _, vc := range f.VerificationCodes {
		t.Run("code/"+vc.ID, func(t *testing.T) {
			got, err := pairing.ComputeVerificationCode(vc.Secret, vc.Nonce)
			if err != nil {
				t.Fatalf("ComputeVerificationCode error: %v", err)
			}
			if got != vc.ExpectedCode {
				t.Fatalf("got %q, want %q", got, vc.ExpectedCode)
			}
			if formatted := pairing.FormatVerificationCode(got); formatted != vc.ExpectedFormatted {
				t.Fatalf("FormatVerificationCode(%q) = %q, want %q", got, formatted, vc.ExpectedFormatted)
			}
		})
	}
	if pairing.FormatVerificationCode("abc") != "abc" {
		t.Fatalf("unexpected format for non-6-digit string")
	}

	for _, inv := range f.InvalidVerificationInputs {
		t.Run("invalid_code/"+inv.ID, func(t *testing.T) {
			if _, err := pairing.ComputeVerificationCode(inv.Secret, inv.Nonce); err == nil {
				t.Fatalf("expected error for %s (%s)", inv.ID, inv.Reason)
			}
		})
	}

	t.Run("tokenHashing", func(t *testing.T) {
		got := pairing.SHA256Hex(f.TokenHashing.Token)
		if got != f.TokenHashing.ExpectedSHA256 {
			t.Fatalf("SHA256Hex = %q, want %q", got, f.TokenHashing.ExpectedSHA256)
		}
		if !pairing.IsValidDeviceTokenHex(f.TokenHashing.Token) {
			t.Fatalf("expected valid 64-hex token")
		}
	})

	t.Run("certFingerprint", func(t *testing.T) {
		derFromHex, err := hex.DecodeString(f.CertFingerprint.DerHex)
		if err != nil {
			t.Fatalf("decode derHex: %v", err)
		}
		derFromB64, err := base64.StdEncoding.DecodeString(f.CertFingerprint.DerBase64)
		if err != nil {
			t.Fatalf("decode derBase64: %v", err)
		}
		if got := pairing.ComputeCertFingerprintSHA256(derFromHex); got != f.CertFingerprint.ExpectedSHA256 {
			t.Fatalf("cert fp from hex = %q, want %q", got, f.CertFingerprint.ExpectedSHA256)
		}
		if got := pairing.ComputeCertFingerprintSHA256(derFromB64); got != f.CertFingerprint.ExpectedSHA256 {
			t.Fatalf("cert fp from b64 = %q, want %q", got, f.CertFingerprint.ExpectedSHA256)
		}
		norm, ok := pairing.NormalizeFingerprint(f.CertFingerprint.ColonUpperInput)
		if !ok || norm != f.CertFingerprint.ExpectedSHA256 {
			t.Fatalf("NormalizeFingerprint = (%q, %v), want %q", norm, ok, f.CertFingerprint.ExpectedSHA256)
		}
		if _, ok := pairing.NormalizeFingerprint("not-a-fp"); ok {
			t.Fatalf("expected invalid fingerprint normalization")
		}
		if !pairing.VerifyLanCertificateFingerprint(f.CertFingerprint.ExpectedSHA256, derFromHex) {
			t.Fatalf("VerifyLanCertificateFingerprint should match")
		}
		if pairing.VerifyLanCertificateFingerprint("deadbeef", derFromHex) {
			t.Fatalf("VerifyLanCertificateFingerprint should reject invalid hex")
		}
		if pairing.VerifyLanCertificateFingerprint(f.CertFingerprint.ExpectedSHA256, []byte("wrong")) {
			t.Fatalf("VerifyLanCertificateFingerprint should reject mismatched DER")
		}
	})

	for _, v := range f.QRURIs.Valid {
		t.Run("qr_valid/"+v.ID, func(t *testing.T) {
			got, err := pairing.ParsePairingURI(v.URI)
			if err != nil {
				t.Fatalf("ParsePairingURI(%q) error: %v", v.URI, err)
			}
			if got.Scheme != v.Expected.Scheme || got.Version != v.Expected.Version ||
				got.Name != v.Expected.Name || got.Pair != v.Expected.Pair || got.FP != v.Expected.FP {
				t.Fatalf("parsed mismatch: got %+v, want %+v", got, v.Expected)
			}
			if len(got.URLs) != len(v.Expected.URLs) {
				t.Fatalf("urls len mismatch: got %v, want %v", got.URLs, v.Expected.URLs)
			}
			for i := range got.URLs {
				if got.URLs[i] != v.Expected.URLs[i] {
					t.Fatalf("url[%d] = %q, want %q", i, got.URLs[i], v.Expected.URLs[i])
				}
			}
			rebuilt, err := pairing.BuildPairingURI(got)
			if err != nil {
				t.Fatalf("BuildPairingURI round-trip error: %v", err)
			}
			reparsed, err := pairing.ParsePairingURI(rebuilt)
			if err != nil || reparsed.Pair != got.Pair || reparsed.Name != got.Name {
				t.Fatalf("reparse failed: (%+v, %v)", reparsed, err)
			}
		})
	}

	for _, inv := range f.QRURIs.Invalid {
		t.Run("qr_invalid/"+inv.ID, func(t *testing.T) {
			if _, err := pairing.ParsePairingURI(inv.URI); err == nil {
				t.Fatalf("expected error for invalid QR %s (%s)", inv.ID, inv.Reason)
			}
		})
	}

	for _, tr := range f.TLSRoutes {
		t.Run("tls/"+tr.URL, func(t *testing.T) {
			got, err := pairing.ClassifyRouteURL(tr.URL, pairing.RouteClassifyOptions{
				MeshDNSSuffix: tr.MeshDNSSuffix,
			})
			if err != nil {
				t.Fatalf("ClassifyRouteURL(%q) error: %v", tr.URL, err)
			}
			if string(got.Kind) != tr.ExpectedKind {
				t.Fatalf("Kind = %q, want %q", got.Kind, tr.ExpectedKind)
			}
			if string(got.Policy) != tr.ExpectedPolicy {
				t.Fatalf("Policy = %q, want %q", got.Policy, tr.ExpectedPolicy)
			}
			if got.RequiresFingerprint != tr.RequiresFingerprint {
				t.Fatalf("RequiresFingerprint = %v, want %v", got.RequiresFingerprint, tr.RequiresFingerprint)
			}
			if got.Priority != tr.Priority {
				t.Fatalf("Priority = %d, want %d", got.Priority, tr.Priority)
			}
		})
	}
}

func TestPairingURIAndTLSEdgeCases(t *testing.T) {
	sec, err := pairing.GeneratePairSecret()
	if err != nil || !pairing.IsValidSecretHex(sec) {
		t.Fatalf("GeneratePairSecret failed: %q, %v", sec, err)
	}
	nonce, err := pairing.GenerateNonce()
	if err != nil || !pairing.IsValidNonceHex(nonce) {
		t.Fatalf("GenerateNonce failed: %q, %v", nonce, err)
	}
	tok, err := pairing.GenerateDeviceToken()
	if err != nil || !pairing.IsValidDeviceTokenHex(tok) {
		t.Fatalf("GenerateDeviceToken failed: %q, %v", tok, err)
	}
	if pairing.ConstantTimeHexEquals("abc", "abcd") {
		t.Fatalf("different lengths must not be equal")
	}

	// BuildPairingURI validation errors
	badPayloads := []pairing.QRPayload{
		{Scheme: "123bad", Version: 2, Name: "Lab", Pair: sec, URLs: []string{"https://lab.ts.net"}},
		{Scheme: "fototeca", Version: 2, Name: "  ", Pair: sec, URLs: []string{"https://lab.ts.net"}},
		{Scheme: "fototeca", Version: 2, Name: "Lab", Pair: "short", URLs: []string{"https://lab.ts.net"}},
		{Scheme: "fototeca", Version: 2, Name: "Lab", Pair: sec, URLs: nil},
		{Scheme: "fototeca", Version: 2, Name: "Lab", Pair: sec, URLs: []string{"https://user:pass@lab.ts.net"}},
		{Scheme: "fototeca", Version: 2, Name: "Lab", Pair: sec, URLs: []string{"https://lab.ts.net?token=abc"}},
		{Scheme: "fototeca", Version: 2, Name: "Lab", Pair: sec, URLs: []string{"https://192.168.1.1:8480"}},
	}
	for i, p := range badPayloads {
		if _, err := pairing.BuildPairingURI(p); err == nil {
			t.Fatalf("case %d: expected BuildPairingURI error", i)
		}
	}

	// ParsePairingURI extra edge cases: embedded credentials and route secret params
	if _, err := pairing.ParsePairingURI("fototeca://user:pass@pair?v=2&name=Lab&pair=" + sec + "&url=https%3A%2F%2Flab.ts.net"); err == nil {
		t.Fatalf("expected error for credentials in pairing URI")
	}
	if _, err := pairing.ParsePairingURI("fototeca://pair?v=2&name=Lab&pair=" + sec + "&url=https%3A%2F%2Flab.ts.net%3FapiKey%3Dsecret"); err == nil {
		t.Fatalf("expected error for secret query param in route URL")
	}

	// SortRoutesByPreference
	sorted, err := pairing.SortRoutesByPreference([]string{
		"https://public.example.org:443",
		"https://192.168.1.50:8480",
		"https://homelab.mesh.example.com:8480",
		"https://homelab.example.ts.net:8480",
	}, pairing.RouteClassifyOptions{MeshDNSSuffix: ".mesh.example.com."})
	if err != nil {
		t.Fatalf("SortRoutesByPreference error: %v", err)
	}
	if sorted[0].Kind != pairing.RouteKindMeshCustom || sorted[1].Kind != pairing.RouteKindTailscale ||
		sorted[2].Kind != pairing.RouteKindLanRFC1918 || sorted[3].Kind != pairing.RouteKindPublic {
		t.Fatalf("unexpected sort order: %+v", sorted)
	}
	if _, err := pairing.SortRoutesByPreference([]string{"http://bad.example.com"}, pairing.RouteClassifyOptions{}); err == nil {
		t.Fatalf("expected error sorting non-https url")
	}

	// Extra hostname/URL edge cases
	if _, err := pairing.ClassifyHostname("   ", pairing.RouteClassifyOptions{}); err == nil {
		t.Fatalf("expected error for empty hostname")
	}
	if kind, err := pairing.ClassifyHostname("[fe80::1%en0]", pairing.RouteClassifyOptions{}); err != nil || kind != pairing.RouteKindLanLinkLocal {
		t.Fatalf("IPv6 zone classify = (%q, %v), want lan-link-local", kind, err)
	}
	if kind, err := pairing.ClassifyHostname("2001:db8::1", pairing.RouteClassifyOptions{}); err != nil || kind != pairing.RouteKindPublic {
		t.Fatalf("IPv6 public classify = (%q, %v), want public", kind, err)
	}
	if kind, err := pairing.ClassifyHostname("0.0.0.0", pairing.RouteClassifyOptions{}); err != nil || kind != pairing.RouteKindLoopback {
		t.Fatalf("0.0.0.0 classify = (%q, %v), want loopback", kind, err)
	}
	if _, err := pairing.ClassifyRouteURL("not-a-url", pairing.RouteClassifyOptions{}); err == nil {
		t.Fatalf("expected error for invalid URL")
	}
	if _, err := pairing.ClassifyRouteURL("https://example.com:99999", pairing.RouteClassifyOptions{}); err == nil {
		t.Fatalf("expected error for invalid port")
	}
}

func TestPairingServerLifecycleAndPersistence(t *testing.T) {
	now := time.Date(2026, 11, 24, 15, 0, 0, 0, time.UTC)
	clock := func() time.Time { return now }

	tmpDir := t.TempDir()
	devicesFile := filepath.Join(tmpDir, "nested", "devices.json")

	srv, err := pairing.NewServer(pairing.ServerOptions{
		DevicesFile:           devicesFile,
		Now:                   clock,
		SecretTTL:             10 * time.Minute,
		RequestTTL:            2 * time.Minute,
		MaxClaimsPerSecret:    2,
		TokenRedeliveryWindow: 60 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewServer error: %v", err)
	}

	// Claim without secret -> 404
	if _, err := srv.Claim(pairing.ClaimInput{
		Secret: pairing.TestVector.Secret,
		Nonce:  pairing.TestVector.Nonce,
	}); err == nil {
		t.Fatalf("expected unknown_secret error")
	}

	// Invalid secret / invalid nonce -> 400
	if _, err := srv.Claim(pairing.ClaimInput{Secret: "short", Nonce: pairing.TestVector.Nonce}); err == nil {
		t.Fatalf("expected invalid_secret")
	}
	if _, err := srv.Claim(pairing.ClaimInput{Secret: pairing.TestVector.Secret, Nonce: "bad"}); err == nil {
		t.Fatalf("expected invalid_nonce")
	}

	// Create secret and claim twice (max=2), 3rd fails with 429
	secResp, err := srv.CreateSecret()
	if err != nil || !pairing.IsValidSecretHex(secResp.Secret) {
		t.Fatalf("CreateSecret failed: %+v, %v", secResp, err)
	}

	claim1, err := srv.Claim(pairing.ClaimInput{
		Secret:   secResp.Secret,
		Device:   "Galaxy\x00 S24+",
		Platform: "android",
		Nonce:    "0123456789abcdef",
	})
	if err != nil {
		t.Fatalf("claim1 failed: %v", err)
	}
	claim2, err := srv.Claim(pairing.ClaimInput{
		Secret: secResp.Secret,
		Device: "iPad",
		Nonce:  "fedcba9876543210",
	})
	if err != nil {
		t.Fatalf("claim2 failed: %v", err)
	}
	if _, err := srv.Claim(pairing.ClaimInput{
		Secret: secResp.Secret,
		Device: "Third",
		Nonce:  "1111222233334444",
	}); err == nil {
		t.Fatalf("expected too_many_claims error")
	} else {
		var pe *pairing.Error
		if !errors.As(err, &pe) || pe.Status != 429 || pe.Code != "too_many_claims" {
			t.Fatalf("unexpected error: %v", err)
		}
	}

	// Pending should list both
	pending := srv.Pending()
	if len(pending) != 2 || pending[0].Device != "Galaxy S24+" {
		t.Fatalf("unexpected pending: %+v", pending)
	}

	// Poll pending before approval
	pResp, err := srv.Poll(claim1.RequestID, secResp.Secret)
	if err != nil || pResp.Status != pairing.ClaimPending {
		t.Fatalf("poll pending: %+v, %v", pResp, err)
	}
	// Wrong secret on poll/ack -> 404
	if _, err := srv.Poll(claim1.RequestID, "00000000000000000000000000000000"); err == nil {
		t.Fatalf("expected 404 for wrong secret on poll")
	}
	if err := srv.Ack(claim1.RequestID, "00000000000000000000000000000000"); err == nil {
		t.Fatalf("expected 404 for wrong secret on ack")
	}

	// Approve claim1 as owner (invalidates secret & denies claim2)
	dev, err := srv.Approve(claim1.RequestID, pairing.ApproveOptions{
		Role: pairing.RoleOwner,
		User: &pairing.PairedUserInfo{ID: "u1", Username: "diego", Scopes: []string{"all"}},
	})
	if err != nil || dev.Role != pairing.RoleOwner {
		t.Fatalf("Approve failed: %+v, %v", dev, err)
	}

	// Approving again fails with 409 request_closed
	if _, err := srv.Approve(claim1.RequestID, pairing.ApproveOptions{}); err == nil {
		t.Fatalf("expected request_closed")
	}

	// claim2 was auto-denied
	p2, err := srv.Poll(claim2.RequestID, secResp.Secret)
	if err != nil || p2.Status != pairing.ClaimDenied {
		t.Fatalf("expected claim2 denied, got %+v, %v", p2, err)
	}

	// Reusing used secret fails with 410 secret_used
	if _, err := srv.Claim(pairing.ClaimInput{
		Secret: secResp.Secret,
		Nonce:  "1111222233334444",
	}); err == nil {
		t.Fatalf("expected secret_used")
	} else {
		var pe *pairing.Error
		if !errors.As(err, &pe) || pe.Status != 410 || pe.Code != "secret_used" {
			t.Fatalf("unexpected error: %v", err)
		}
	}

	// Poll returns token & supports redelivery within 60s
	pApproved, err := srv.Poll(claim1.RequestID, secResp.Secret)
	if err != nil || pApproved.Status != pairing.ClaimApproved || !pairing.IsValidDeviceTokenHex(pApproved.Token) {
		t.Fatalf("expected approved token, got %+v, %v", pApproved, err)
	}
	now = now.Add(30 * time.Second)
	pRedeliver, err := srv.Poll(claim1.RequestID, secResp.Secret)
	if err != nil || pRedeliver.Token != pApproved.Token {
		t.Fatalf("expected redelivered token within 60s")
	}

	// Ack wipes plaintext token from memory
	if err := srv.Ack(claim1.RequestID, secResp.Secret); err != nil {
		t.Fatalf("Ack failed: %v", err)
	}
	pAfterAck, err := srv.Poll(claim1.RequestID, secResp.Secret)
	if err != nil || pAfterAck.Token != "" || pAfterAck.DeviceID != dev.ID {
		t.Fatalf("expected empty token after ack, got %+v, %v", pAfterAck, err)
	}

	// Verify devices.json permissions (0600) and that raw token is NOT stored, only SHA-256 hash
	info, err := os.Stat(devicesFile)
	if err != nil {
		t.Fatalf("stat devices.json: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("devices.json mode = %o, want 0600", perm)
	}
	rawFile, err := os.ReadFile(devicesFile)
	if err != nil {
		t.Fatalf("read devices.json: %v", err)
	}
	if strings.Contains(string(rawFile), pApproved.Token) {
		t.Fatalf("plaintext token leaked into devices.json!")
	}
	if !strings.Contains(string(rawFile), pairing.SHA256Hex(pApproved.Token)) {
		t.Fatalf("token hash missing from devices.json")
	}

	// Reload from disk in a fresh Server instance and authenticate
	srv2, err := pairing.NewServer(pairing.ServerOptions{
		DevicesFile: devicesFile,
		Now:         clock,
	})
	if err != nil {
		t.Fatalf("reload server: %v", err)
	}
	if devs := srv2.Devices(); len(devs) != 1 || devs[0].ID != dev.ID {
		t.Fatalf("reloaded devices mismatch: %+v", devs)
	}
	authed := srv2.AuthenticateToken(pApproved.Token)
	if authed == nil || authed.ID != dev.ID {
		t.Fatalf("AuthenticateToken failed after reload")
	}
	if srv2.AuthenticateToken("wrong-token") != nil || srv2.AuthenticateToken("") != nil {
		t.Fatalf("AuthenticateToken should reject wrong/empty tokens")
	}

	// Advance clock > 5m to trigger lastSeenAt update
	now = now.Add(6 * time.Minute)
	if authed2 := srv2.AuthenticateToken(pApproved.Token); authed2 == nil || authed2.LastSeenAt == "" {
		t.Fatalf("expected lastSeenAt update")
	}

	// Revoke
	ok, err := srv2.Revoke("nonexistent")
	if err != nil || ok {
		t.Fatalf("expected false revoking nonexistent device")
	}
	ok, err = srv2.Revoke(dev.ID)
	if err != nil || !ok {
		t.Fatalf("expected true revoking device: %v, %v", ok, err)
	}
	if srv2.AuthenticateToken(pApproved.Token) != nil {
		t.Fatalf("revoked token must be rejected immediately")
	}
}

func TestPairingExpirationDenyAndRedeliveryExpiry(t *testing.T) {
	now := time.Date(2026, 11, 24, 15, 0, 0, 0, time.UTC)
	srv, err := pairing.NewServer(pairing.ServerOptions{
		Now:                   func() time.Time { return now },
		SecretTTL:             5 * time.Minute,
		RequestTTL:            1 * time.Minute,
		TokenRedeliveryWindow: 30 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	// Test Deny + secret rotation expiring pending claims
	sec, _ := srv.CreateSecret()
	c1, _ := srv.Claim(pairing.ClaimInput{Secret: sec.Secret, Nonce: "0123456789abcdef"})
	if err := srv.Deny(c1.RequestID); err != nil {
		t.Fatalf("Deny failed: %v", err)
	}
	if err := srv.Deny("missing"); err == nil {
		t.Fatalf("expected error denying unknown request")
	}

	// Redelivery expiration without ack
	c2, _ := srv.Claim(pairing.ClaimInput{Secret: sec.Secret, Nonce: "1111222233334444"})
	if _, err := srv.Approve(c2.RequestID, pairing.ApproveOptions{Role: pairing.RoleFriend}); err != nil {
		t.Fatalf("Approve friend failed: %v", err)
	}
	p1, err := srv.Poll(c2.RequestID, sec.Secret)
	if err != nil || p1.Token == "" || p1.Role != pairing.RoleFriend {
		t.Fatalf("expected friend token: %+v, %v", p1, err)
	}
	now = now.Add(31 * time.Second)
	p2, err := srv.Poll(c2.RequestID, sec.Secret)
	if err != nil || p2.Token != "" {
		t.Fatalf("expected token expired after redelivery window: %+v, %v", p2, err)
	}

	// Secret expiration
	sec2, _ := srv.CreateSecret()
	c3, _ := srv.Claim(pairing.ClaimInput{Secret: sec2.Secret, Nonce: "abcdef0123456789"})
	now = now.Add(2 * time.Minute) // request expired (> 1m), swept after 2*RequestTTL
	if p3, err := srv.Poll(c3.RequestID, sec2.Secret); err != nil || p3.Status != pairing.ClaimExpired {
		t.Fatalf("expected expired claim, got %+v, %v", p3, err)
	}

	now = now.Add(10 * time.Minute) // secret expired (> 5m)
	if _, err := srv.Claim(pairing.ClaimInput{Secret: sec2.Secret, Nonce: "abcdef0123456789"}); err == nil {
		t.Fatalf("expected secret_expired")
	} else {
		var pe *pairing.Error
		if !errors.As(err, &pe) || pe.Status != 410 || pe.Code != "secret_expired" {
			t.Fatalf("unexpected error: %v", err)
		}
	}

	// Rotating secret expires existing pending claim
	sec3, _ := srv.CreateSecret()
	c4, _ := srv.Claim(pairing.ClaimInput{Secret: sec3.Secret, Nonce: "abcdef0123456789"})
	_, _ = srv.CreateSecret()
	if p4, err := srv.Poll(c4.RequestID, sec3.Secret); err != nil || p4.Status != pairing.ClaimExpired {
		t.Fatalf("expected claim expired on secret rotation: %+v, %v", p4, err)
	}
}

func TestRateLimiter(t *testing.T) {
	now := time.Date(2026, 11, 24, 15, 0, 0, 0, time.UTC)
	lim := pairing.NewSlidingWindowRateLimiter(2, time.Minute, func() time.Time { return now })
	if !lim.Allow("10.0.0.1") || !lim.Allow("10.0.0.1") {
		t.Fatalf("first 2 requests should be allowed")
	}
	if lim.Allow("10.0.0.1") {
		t.Fatalf("3rd request should be blocked")
	}
	if !lim.Allow("10.0.0.2") {
		t.Fatalf("independent IP should be allowed")
	}
	now = now.Add(61 * time.Second)
	if !lim.Allow("10.0.0.1") {
		t.Fatalf("request after window should be allowed")
	}
}
