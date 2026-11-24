package server_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/selfstream-hub/kit-go/discovery"
	"github.com/selfstream-hub/kit-go/pairing"
	"github.com/selfstream-hub/kit-go/server"
)

func newTestHandler(t *testing.T, optsOverride func(*server.Options)) (*server.Handler, *pairing.Server) {
	t.Helper()
	pSrv, err := pairing.NewServer(pairing.ServerOptions{})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	manifest, err := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:          "revela-photos",
		DisplayName:  "Revela Photos",
		Version:      "0.1.0",
		Capabilities: []string{"sync", "demo"},
	})
	if err != nil {
		t.Fatalf("BuildServiceManifest: %v", err)
	}
	opts := server.Options{
		Manifest:   manifest,
		Pairing:    pSrv,
		ServerName: "HomeLab",
		QR: &server.QRConfig{
			URLs: func() []string { return []string{"https://homelab.mesh.example.com:8480"} },
		},
	}
	if optsOverride != nil {
		optsOverride(&opts)
	}
	h, err := server.NewHandler(opts)
	if err != nil {
		t.Fatalf("NewHandler: %v", err)
	}
	return h, pSrv
}

func doReq(h http.Handler, method, target, remoteAddr string, headers map[string]string, body any) *httptest.ResponseRecorder {
	var rBody *bytes.Reader
	if body != nil {
		switch v := body.(type) {
		case string:
			rBody = bytes.NewReader([]byte(v))
		default:
			b, _ := json.Marshal(v)
			rBody = bytes.NewReader(b)
		}
	} else {
		rBody = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, target, rBody)
	req.RemoteAddr = remoteAddr
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func TestFullPairingHTTPFlow(t *testing.T) {
	h, _ := newTestHandler(t, nil)

	// 1. Manifest
	rr := doReq(h, http.MethodGet, discovery.ManifestPath, "198.51.100.10:1234", nil, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("manifest status = %d", rr.Code)
	}
	if res := discovery.ValidateServiceManifestJSON(rr.Body.Bytes()); !res.Valid {
		t.Fatalf("invalid manifest served: %v", res.Errors)
	}

	// 2. Health
	rr = doReq(h, http.MethodGet, "/healthz", "198.51.100.10:1234", nil, nil)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), `"ok":true`) {
		t.Fatalf("health unexpected: %d %s", rr.Code, rr.Body.String())
	}

	// 3. GET /v1/pair without Bearer -> 401
	rr = doReq(h, http.MethodGet, "/v1/pair", "198.51.100.10:1234", nil, nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rr.Code)
	}

	// 4. Admin route from non-loopback without auth -> 403
	rr = doReq(h, http.MethodPost, "/v1/admin/pair/secret", "198.51.100.10:1234", nil, nil)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rr.Code)
	}
	// Admin route from loopback WITH X-Forwarded-For -> 403
	rr = doReq(h, http.MethodPost, "/v1/admin/pair/secret", "127.0.0.1:1234", map[string]string{
		"X-Forwarded-For": "100.64.0.5",
	}, nil)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when X-Forwarded-For present, got %d", rr.Code)
	}

	// 5. Admin create secret from loopback -> 201 + QR uri
	rr = doReq(h, http.MethodPost, "/v1/admin/pair/secret", "127.0.0.1:1234", nil, nil)
	if rr.Code != http.StatusCreated {
		t.Fatalf("create secret status = %d %s", rr.Code, rr.Body.String())
	}
	var secResp pairing.SecretResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &secResp); err != nil {
		t.Fatalf("decode secret response: %v", err)
	}
	parsedURI, err := pairing.ParsePairingURI(secResp.URI)
	if err != nil || parsedURI.Pair != secResp.Secret {
		t.Fatalf("invalid emitted QR uri: %q, %v", secResp.URI, err)
	}

	// 6. Claim -> 202 + matching 6-digit code
	nonce := "0123456789abcdef"
	expectedCode, _ := pairing.ComputeVerificationCode(secResp.Secret, nonce)
	rr = doReq(h, http.MethodPost, "/v1/pair/claim", "127.0.0.1:5000", map[string]string{
		"X-Forwarded-For": "100.64.0.99",
	}, map[string]string{
		"secret":   secResp.Secret,
		"device":   "Galaxy S24+",
		"platform": "android",
		"nonce":    nonce,
	})
	if rr.Code != http.StatusAccepted {
		t.Fatalf("claim status = %d %s", rr.Code, rr.Body.String())
	}
	var claimResp pairing.ClaimResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &claimResp)
	if claimResp.Code != expectedCode {
		t.Fatalf("code = %q, want %q", claimResp.Code, expectedCode)
	}

	// 7. Pending lists claim
	rr = doReq(h, http.MethodGet, "/v1/admin/pair/pending", "[::1]:1234", nil, nil)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), claimResp.RequestID) {
		t.Fatalf("pending unexpected: %d %s", rr.Code, rr.Body.String())
	}

	// 8. Approve -> 200
	rr = doReq(h, http.MethodPost, "/v1/admin/pair/approve/"+claimResp.RequestID, "127.0.0.1:1234", nil, map[string]string{
		"role": "owner",
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("approve status = %d %s", rr.Code, rr.Body.String())
	}

	// 9. Poll -> 200 approved + token
	rr = doReq(h, http.MethodGet, "/v1/pair/claim/"+claimResp.RequestID, "198.51.100.10:1234", map[string]string{
		"X-Pair-Secret": secResp.Secret,
	}, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("poll status = %d %s", rr.Code, rr.Body.String())
	}
	var pollResp pairing.PollResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &pollResp)
	if pollResp.Status != pairing.ClaimApproved || !pairing.IsValidDeviceTokenHex(pollResp.Token) {
		t.Fatalf("unexpected poll: %+v", pollResp)
	}

	// 10. Ack -> 200, subsequent poll has no token
	rr = doReq(h, http.MethodPost, "/v1/pair/claim/"+claimResp.RequestID+"/ack", "198.51.100.10:1234", map[string]string{
		"X-Pair-Secret": secResp.Secret,
	}, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("ack status = %d", rr.Code)
	}
	rr = doReq(h, http.MethodGet, "/v1/pair/claim/"+claimResp.RequestID+"?secret="+secResp.Secret, "198.51.100.10:1234", nil, nil)
	if rr.Code != http.StatusOK || strings.Contains(rr.Body.String(), pollResp.Token) {
		t.Fatalf("token must not be returned after ack: %s", rr.Body.String())
	}

	// 11. Authenticated GET /v1/pair -> 200
	rr = doReq(h, http.MethodGet, "/v1/pair", "198.51.100.10:1234", map[string]string{
		"Authorization": "Bearer " + pollResp.Token,
	}, nil)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), pollResp.DeviceID) {
		t.Fatalf("GET /v1/pair failed: %d %s", rr.Code, rr.Body.String())
	}

	// 12. Owner Bearer can access admin routes from remote IP!
	rr = doReq(h, http.MethodGet, "/v1/admin/devices", "198.51.100.10:1234", map[string]string{
		"Authorization": "Bearer " + pollResp.Token,
	}, nil)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), pollResp.DeviceID) {
		t.Fatalf("admin devices with owner bearer failed: %d %s", rr.Code, rr.Body.String())
	}

	// 13. Revoke device -> 200, revoking again -> 404, subsequent GET /v1/pair -> 401
	rr = doReq(h, http.MethodDelete, "/v1/admin/devices/"+pollResp.DeviceID, "127.0.0.1:1234", nil, nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("revoke failed: %d", rr.Code)
	}
	rr = doReq(h, http.MethodDelete, "/v1/admin/devices/"+pollResp.DeviceID, "127.0.0.1:1234", nil, nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("second revoke expected 404, got %d", rr.Code)
	}
	rr = doReq(h, http.MethodGet, "/v1/pair", "198.51.100.10:1234", map[string]string{
		"Authorization": "Bearer " + pollResp.Token,
	}, nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("revoked token expected 401, got %d", rr.Code)
	}
}

func TestHandlerEdgeCasesRateLimitHealthAndDeny(t *testing.T) {
	// Invalid options fail-fast
	if _, err := server.NewHandler(server.Options{}); err == nil {
		t.Fatalf("expected error without pairing server")
	}
	pSrv, _ := pairing.NewServer(pairing.ServerOptions{})
	if _, err := server.NewHandler(server.Options{Pairing: pSrv}); err == nil {
		t.Fatalf("expected error with invalid manifest")
	}

	unhealthy := false
	nextCalled := false
	h, _ := newTestHandler(t, func(o *server.Options) {
		o.HealthCheck = func(context.Context) bool { return !unhealthy }
		o.ClaimRateLimiter = pairing.NewSlidingWindowRateLimiter(1, time.Minute, nil)
		o.PollRateLimiter = pairing.NewSlidingWindowRateLimiter(1, time.Minute, nil)
		o.IsExtraAdmin = func(r *http.Request) bool { return r.Header.Get("X-Test-Admin") == "1" }
		o.Next = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			nextCalled = true
			w.WriteHeader(http.StatusTeapot)
		})
	})

	// Unhealthy -> 503
	unhealthy = true
	if rr := doReq(h, http.MethodGet, "/healthz", "127.0.0.1:1", nil, nil); rr.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", rr.Code)
	}

	// Non-suite route delegates to Next
	if rr := doReq(h, http.MethodGet, "/api/custom", "127.0.0.1:1", nil, nil); rr.Code != http.StatusTeapot || !nextCalled {
		t.Fatalf("expected Next handler")
	}

	// Unknown pairing route -> 404
	if rr := doReq(h, http.MethodGet, "/v1/pair/unknown", "127.0.0.1:1", nil, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rr.Code)
	}

	// Extra admin header allows remote admin access
	rr := doReq(h, http.MethodPost, "/v1/admin/pair/secret", "198.51.100.10:1", map[string]string{
		"X-Test-Admin": "1",
	}, nil)
	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201 via IsExtraAdmin, got %d", rr.Code)
	}
	var sec pairing.SecretResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &sec)

	// Invalid JSON -> 400; Oversized payload -> 413; Rate limit -> 429
	if rr := doReq(h, http.MethodPost, "/v1/pair/claim", "10.0.0.1:1", nil, "{bad json"); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on bad json, got %d", rr.Code)
	}
	if rr := doReq(h, http.MethodPost, "/v1/pair/claim", "10.0.0.1:1", nil, map[string]string{}); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on claim rate limit, got %d", rr.Code)
	}
	big := strings.Repeat("a", 20*1024)
	if rr := doReq(h, http.MethodPost, "/v1/pair/claim", "10.0.0.2:1", nil, big); rr.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 on oversized body, got %d", rr.Code)
	}

	// Deny route & poll rate limit
	rr = doReq(h, http.MethodPost, "/v1/pair/claim", "10.0.0.3:1", nil, map[string]string{
		"secret": sec.Secret,
		"nonce":  "0123456789abcdef",
	})
	var claim pairing.ClaimResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &claim)

	if rr := doReq(h, http.MethodPost, "/v1/admin/pair/deny/"+claim.RequestID, "127.0.0.1:1", nil, nil); rr.Code != http.StatusOK {
		t.Fatalf("deny failed: %d", rr.Code)
	}
	if rr := doReq(h, http.MethodGet, "/v1/pair/claim/"+claim.RequestID, "10.0.0.9:1", map[string]string{"X-Pair-Secret": sec.Secret}, nil); rr.Code != http.StatusOK {
		t.Fatalf("first poll failed: %d", rr.Code)
	}
	if rr := doReq(h, http.MethodGet, "/v1/pair/claim/"+claim.RequestID, "10.0.0.9:1", map[string]string{"X-Pair-Secret": sec.Secret}, nil); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on poll rate limit, got %d", rr.Code)
	}
	// Ack rate limit & error paths
	if rr := doReq(h, http.MethodPost, "/v1/pair/claim/"+claim.RequestID+"/ack", "10.0.0.9:1", map[string]string{"X-Pair-Secret": sec.Secret}, nil); rr.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on ack rate limit, got %d", rr.Code)
	}
	if rr := doReq(h, http.MethodPost, "/v1/pair/claim/"+claim.RequestID+"/ack", "10.0.0.10:1", map[string]string{"X-Pair-Secret": "wrong"}, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on ack with wrong secret, got %d", rr.Code)
	}
	if rr := doReq(h, http.MethodGet, "/v1/pair/claim/"+claim.RequestID, "10.0.0.11:1", map[string]string{"X-Pair-Secret": "wrong"}, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on poll with wrong secret, got %d", rr.Code)
	}
	// Approve invalid JSON & closed request & deny unknown
	if rr := doReq(h, http.MethodPost, "/v1/admin/pair/approve/"+claim.RequestID, "127.0.0.1:1", nil, "{bad"); rr.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on bad approve json, got %d", rr.Code)
	}
	if rr := doReq(h, http.MethodPost, "/v1/admin/pair/approve/"+claim.RequestID, "127.0.0.1:1", nil, "[]"); rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 approving denied claim, got %d", rr.Code)
	}
	if rr := doReq(h, http.MethodPost, "/v1/admin/pair/deny/00000000000000000000000000000000", "127.0.0.1:1", nil, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 denying unknown claim, got %d", rr.Code)
	}

	// Non-suite route without Next -> 404, plus QR with FP and bad QR URL error
	hNoNext, _ := newTestHandler(t, func(o *server.Options) {
		o.QR = &server.QRConfig{
			URLs: func() []string { return []string{"http://bad-not-https.example.com"} },
			FP:   func() string { return "" },
		}
	})
	if rr := doReq(hNoNext, http.MethodGet, "/unknown-route", "127.0.0.1:1", nil, nil); rr.Code != http.StatusNotFound {
		t.Fatalf("expected 404 without Next, got %d", rr.Code)
	}
	if rr := doReq(hNoNext, http.MethodPost, "/v1/admin/pair/secret", "127.0.0.1:1", nil, nil); rr.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on invalid QR config, got %d", rr.Code)
	}

	// Helper edge cases
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = ""
	if got := server.ExtractClientIP(req); got != "127.0.0.1" {
		t.Fatalf("empty remoteAddr IP = %q", got)
	}
	req.Header.Set("Authorization", "BearerNoSpace")
	if got := server.ExtractBearer(req); got != "" {
		t.Fatalf("malformed bearer = %q", got)
	}
	if server.IsLoopbackAddr("") {
		t.Fatalf("empty addr must not be loopback")
	}
}
