package discovery_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/selfstream-hub/kit-go/discovery"
)

type manifestFixtures struct {
	ManifestPath string `json:"manifestPath"`
	Valid        []struct {
		ID       string          `json:"id"`
		Manifest json.RawMessage `json:"manifest"`
	} `json:"valid"`
	Invalid []struct {
		ID       string          `json:"id"`
		Manifest json.RawMessage `json:"manifest"`
		Reason   string          `json:"reason"`
	} `json:"invalid"`
}

type tailscaleFixtures struct {
	TailscaleStatus map[string]struct {
		Input    json.RawMessage `json:"input"`
		Expected struct {
			Mode           string   `json:"mode"`
			MagicDNSSuffix string   `json:"magicDnsSuffix"`
			PeerDNSNames   []string `json:"peerDnsNames"`
		} `json:"expected"`
	} `json:"tailscaleStatus"`
}

func TestManifestVectorFixtures(t *testing.T) {
	path := filepath.Join("..", "..", "suite-kit", "conformance", "fixtures", "manifest-vectors.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read manifest-vectors.json: %v", err)
	}
	var f manifestFixtures
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if f.ManifestPath != discovery.ManifestPath {
		t.Fatalf("ManifestPath = %q, want %q", discovery.ManifestPath, f.ManifestPath)
	}

	for _, tc := range f.Valid {
		t.Run("valid/"+tc.ID, func(t *testing.T) {
			res := discovery.ValidateServiceManifestJSON(tc.Manifest)
			if !res.Valid {
				t.Fatalf("expected valid manifest, got errors: %v", res.Errors)
			}
			m, err := discovery.ParseServiceManifest(tc.Manifest)
			if err != nil {
				t.Fatalf("ParseServiceManifest failed: %v", err)
			}
			if res2 := discovery.ValidateServiceManifest(m); !res2.Valid {
				t.Fatalf("ValidateServiceManifest(struct) failed: %v", res2.Errors)
			}
			if res3 := discovery.ValidateServiceManifest(&m); !res3.Valid {
				t.Fatalf("ValidateServiceManifest(*struct) failed: %v", res3.Errors)
			}
		})
	}

	for _, tc := range f.Invalid {
		t.Run("invalid/"+tc.ID, func(t *testing.T) {
			res := discovery.ValidateServiceManifestJSON(tc.Manifest)
			if res.Valid {
				t.Fatalf("expected invalid manifest (%s), but passed", tc.Reason)
			}
			if _, err := discovery.ParseServiceManifest(tc.Manifest); err == nil {
				t.Fatalf("expected ParseServiceManifest error for %s", tc.ID)
			}
		})
	}
}

func TestBuildServiceManifestAndValidationEdges(t *testing.T) {
	// Legacy alias resolves to canonical SelfStream Hub app slug
	m, err := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:              "fototeca",
		DisplayName:      "Revela Photos",
		Version:          "0.5.0",
		Capabilities:     []string{"sync", "sync", " ", "friend-sharing"},
		MinClientVersion: "0.4.0",
		Links: &discovery.ServiceLinks{
			Repository: "https://github.com/selfstream-hub/revela-photos",
		},
	})
	if err != nil {
		t.Fatalf("BuildServiceManifest failed: %v", err)
	}
	if m.Suite != discovery.SuiteName || m.App != "revela-photos" || m.Pairing.Scheme != "revela-photos://pair" ||
		m.HealthPath != "/healthz" || m.License != discovery.DefaultLicense {
		t.Fatalf("unexpected manifest: %+v", m)
	}
	if len(m.Capabilities) != 2 {
		t.Fatalf("expected deduplicated capabilities, got %v", m.Capabilities)
	}

	// Build error on discontinued / unknown app
	for _, badApp := range []string{"unknown", "network-console"} {
		if _, err := discovery.BuildServiceManifest(discovery.BuildManifestInput{
			App:         badApp,
			DisplayName: "X",
			Version:     "1.0.0",
		}); err == nil {
			t.Fatalf("expected error for app %q", badApp)
		}
	}

	// Pointer nil & invalid JSON & malformed fields
	if res := discovery.ValidateServiceManifest((*discovery.ServiceManifest)(nil)); res.Valid {
		t.Fatalf("expected nil pointer invalid")
	}
	if res := discovery.ValidateServiceManifestJSON([]byte("{bad json")); res.Valid {
		t.Fatalf("expected invalid json")
	}
	badDocs := []string{
		`{"suite":123,"schemaVersion":1,"app":"dita","displayName":"","version":"","pairing":"nope","capabilities":"nope","healthPath":123,"license":123,"minClientVersion":"","links":"nope"}`,
		`{"suite":"selfstream","schemaVersion":1,"app":"dita","displayName":"Dita","version":"1.0.0","pairing":{"version":2,"scheme":"dita://pair","claimPath":"/v1/pair/claim","extra":1},"capabilities":["ok"],"healthPath":"/healthz","license":"AGPL-3.0-or-later","links":{"unknown":"https://a.com","web":123,"docs":"://bad"}}`,
		`{"suite":"selfstream","schemaVersion":1,"app":"dita","displayName":"Dita","version":"1.0.0","pairing":{"version":2,"scheme":"dita://pair","claimPath":"/v1/pair/claim"},"capabilities":["ghp_1234567890123456789012345"],"healthPath":"/healthz","license":"AGPL-3.0-or-later"}`,
	}
	for i, doc := range badDocs {
		if res := discovery.ValidateServiceManifestJSON([]byte(doc)); res.Valid {
			t.Fatalf("badDoc %d unexpectedly valid", i)
		}
	}
	// Exact int matching via Go map with int/int64/json.Number
	res := discovery.ValidateServiceManifest(map[string]any{
		"suite":         discovery.SuiteName,
		"schemaVersion": int64(1),
		"app":           "vitrola",
		"displayName":   "Vitrola",
		"version":       "1.0.0",
		"pairing": map[string]any{
			"version":   json.Number("2"),
			"scheme":    "vitrola://pair",
			"claimPath": "/v1/pair/claim",
		},
		"capabilities": []any{"lossless"},
		"healthPath":   "/healthz",
		"license":      "AGPL-3.0-or-later",
	})
	if !res.Valid {
		t.Fatalf("expected valid Go map manifest: %v", res.Errors)
	}
}

func TestTailscaleStatusFixturesAndClient(t *testing.T) {
	path := filepath.Join("..", "..", "suite-kit", "conformance", "fixtures", "pairing-vectors.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read pairing-vectors.json: %v", err)
	}
	var f tailscaleFixtures
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	for name, tc := range f.TailscaleStatus {
		t.Run("tailscale/"+name, func(t *testing.T) {
			info, err := discovery.ParseTailscaleNetworkInfo(tc.Input)
			if err != nil {
				t.Fatalf("ParseTailscaleNetworkInfo error: %v", err)
			}
			if string(info.Mode) != tc.Expected.Mode {
				t.Fatalf("mode = %q, want %q", info.Mode, tc.Expected.Mode)
			}
			if info.MagicDNSSuffix != tc.Expected.MagicDNSSuffix {
				t.Fatalf("magicDnsSuffix = %q, want %q", info.MagicDNSSuffix, tc.Expected.MagicDNSSuffix)
			}
			if len(info.Peers) != len(tc.Expected.PeerDNSNames) {
				t.Fatalf("peers len = %d, want %d", len(info.Peers), len(tc.Expected.PeerDNSNames))
			}
			for i, wantDNS := range tc.Expected.PeerDNSNames {
				if info.Peers[i].DNSName != wantDNS {
					t.Fatalf("peer[%d].DNSName = %q, want %q", i, info.Peers[i].DNSName, wantDNS)
				}
			}

			peers, err := discovery.ParseTailscaleStatusJSON(tc.Input)
			if err != nil || len(peers) != len(tc.Expected.PeerDNSNames) {
				t.Fatalf("ParseTailscaleStatusJSON failed: %d, %v", len(peers), err)
			}

			suffix := discovery.DetectMeshDNSSuffix(context.Background(), discovery.ClientOptions{
				ExecTailscaleStatus: func(context.Context) ([]byte, error) {
					return tc.Input, nil
				},
			})
			if suffix != tc.Expected.MagicDNSSuffix {
				t.Fatalf("DetectMeshDNSSuffix = %q, want %q", suffix, tc.Expected.MagicDNSSuffix)
			}
		})
	}

	// Suffix-only inference (no ControlURL), duplicate peers, missing ID/HostName, null Peer
	suffixOnlyJSON := []byte(`{
		"CurrentTailnet": {"MagicDNSSuffix": "tail99.ts.net"},
		"Self": {"DNSName": "box.tail99.ts.net."},
		"Peer": {
			"dup": {"DNSName": "box.tail99.ts.net."},
			"empty": {"DNSName": "", "HostName": ""}
		}
	}`)
	info2, err := discovery.ParseTailscaleNetworkInfo(suffixOnlyJSON)
	if err != nil || info2.Mode != discovery.MeshModeTailscale || len(info2.Peers) != 1 || info2.Peers[0].HostName != "box" {
		t.Fatalf("suffixOnly unexpected: %+v, %v", info2, err)
	}
	hsSuffixOnly := []byte(`{"MagicDNSSuffix": "mesh.myhome.org", "Peer": null}`)
	if info3, err := discovery.ParseTailscaleNetworkInfo(hsSuffixOnly); err != nil || info3.Mode != discovery.MeshModeHeadscale {
		t.Fatalf("headscale suffixOnly unexpected: %+v, %v", info3, err)
	}

	// Unknown mode & invalid JSON & exec error
	if info, err := discovery.ParseTailscaleNetworkInfo([]byte(`{}`)); err != nil || info.Mode != discovery.MeshModeUnknown {
		t.Fatalf("expected unknown mode: %+v, %v", info, err)
	}
	if _, err := discovery.ParseTailscaleStatusJSON([]byte(`not-json`)); err == nil {
		t.Fatalf("expected error on invalid json")
	}
	if _, err := discovery.ParseTailscaleNetworkInfo([]byte(`{"Peer": [1,2]}`)); err == nil {
		t.Fatalf("expected error on non-object Peer")
	}
	if s := discovery.DetectMeshDNSSuffix(context.Background(), discovery.ClientOptions{
		ExecTailscaleStatus: func(context.Context) ([]byte, error) {
			return nil, errors.New("cli missing")
		},
	}); s != "" {
		t.Fatalf("expected empty suffix on error, got %q", s)
	}

	// HTTP probing: healthy service, unhealthy service, invalid manifest, non-200
	mHealthy, _ := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:          "revela-photos",
		DisplayName:  "Revela Photos",
		Version:      "0.2.0",
		Capabilities: []string{"sync"},
	})
	mHealthyBytes, _ := json.Marshal(mHealthy)

	mUnhealthy, _ := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:          "vitrola",
		DisplayName:  "Vitrola",
		Version:      "0.2.0",
		Capabilities: []string{"podcasts"},
		HealthPath:   "/health-down",
	})
	mUnhealthyBytes, _ := json.Marshal(mUnhealthy)

	ts1 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case discovery.ManifestPath:
			_, _ = w.Write(mHealthyBytes)
		case "/healthz":
			_, _ = w.Write([]byte(`{"ok":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer ts1.Close()

	ts2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case discovery.ManifestPath:
			_, _ = w.Write(mUnhealthyBytes)
		case "/health-down":
			w.WriteHeader(http.StatusServiceUnavailable)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ts2.Close()

	tsBad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"invalid": true}`))
	}))
	defer tsBad.Close()

	client := discovery.NewClient(discovery.ClientOptions{
		HTTPClient: ts1.Client(),
		Timeout:    2 * time.Second,
		ExecTailscaleStatus: func(context.Context) ([]byte, error) {
			return f.TailscaleStatus["tailscaleEasy"].Input, nil
		},
	})

	peers, err := client.ListTailnetPeers(context.Background())
	if err != nil || len(peers) != 2 {
		t.Fatalf("expected 2 online peers, got %d (%v)", len(peers), err)
	}

	// Discover both healthy and unhealthy -> healthy sorted first
	allFound := client.DiscoverBaseURLs(context.Background(), []string{ts2.URL, ts1.URL, tsBad.URL, ts1.URL + "/404"}, discovery.DiscoverOptions{})
	if len(allFound) != 2 || !allFound[0].Healthy || allFound[1].Healthy {
		t.Fatalf("expected healthy first then unhealthy: %+v", allFound)
	}

	// AppFilter works with legacy alias too ("fototeca" matches "revela-photos")
	filtered := client.DiscoverBaseURLs(context.Background(), []string{ts1.URL, ts2.URL}, discovery.DiscoverOptions{
		AppFilter: "fototeca",
	})
	if len(filtered) != 1 || filtered[0].Manifest.App != "revela-photos" {
		t.Fatalf("alias AppFilter failed: %+v", filtered)
	}

	foundTailnet, err := client.DiscoverTailnet(context.Background(), discovery.DiscoverOptions{
		Peers:         []discovery.TailnetPeer{{DNSName: "offline.example.com", Online: false}},
		ExtraBaseURLs: []string{ts1.URL},
	})
	if err != nil || len(foundTailnet) != 1 {
		t.Fatalf("DiscoverTailnet unexpected: %+v, %v", foundTailnet, err)
	}
}
