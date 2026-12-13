package discovery

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"sort"
	"strings"
	"sync"
	"time"
)

// CanonicalPort maps a Suite app ID to its canonical client/discovery mesh HTTPS port.
type CanonicalPort struct {
	App  string
	Port int
}

// CanonicalDiscoveryPorts lists the canonical client-facing discovery ports (never admin ports).
var CanonicalDiscoveryPorts = []CanonicalPort{
	{App: "dita", Port: 8460},
	{App: "vitrola", Port: 8475},
	{App: "revela-photos", Port: 8480},
	{App: "matine", Port: 8490},
	{App: "lume-books", Port: 8500},
	{App: "lobby", Port: 8510},
	{App: "bau-drive", Port: 8520},
	{App: "nota-bene", Port: 8530},
	{App: "folio", Port: 8540},
	{App: "almanaque", Port: 8550},
	{App: "sarau", Port: 8560},
	{App: "muro", Port: 8570},
	{App: "esteira", Port: 8580},
	{App: "altspace", Port: 8590},
}

// MeshNetworkMode identifies whether the active mesh is Tailscale Easy or Headscale Self-Hosted.
type MeshNetworkMode string

const (
	MeshModeTailscale MeshNetworkMode = "tailscale"
	MeshModeHeadscale MeshNetworkMode = "headscale"
	MeshModeUnknown   MeshNetworkMode = "unknown"
)

// TailnetPeer represents a node discovered from `tailscale status --json`.
type TailnetPeer struct {
	ID           string   `json:"id"`
	HostName     string   `json:"hostName"`
	DNSName      string   `json:"dnsName"`
	TailscaleIPs []string `json:"tailscaleIps"`
	Online       bool     `json:"online"`
	OS           string   `json:"os,omitempty"`
}

// TailnetNetworkInfo summarizes the local mesh network parsed from `tailscale status --json`.
type TailnetNetworkInfo struct {
	Mode           MeshNetworkMode `json:"mode"`
	MagicDNSSuffix string          `json:"magicDnsSuffix,omitempty"`
	ControlURL     string          `json:"controlUrl,omitempty"`
	Peers          []TailnetPeer   `json:"peers"`
}

// DiscoveredService describes a healthy or probed Suite service found on the network.
type DiscoveredService struct {
	BaseURL     string          `json:"baseUrl"`
	PeerDNSName string          `json:"peerDnsName,omitempty"`
	Manifest    ServiceManifest `json:"manifest"`
	Healthy     bool            `json:"healthy"`
	LatencyMs   int64           `json:"latencyMs"`
}

func normalizeSuffix(raw string) string {
	return strings.Trim(strings.ToLower(strings.TrimSpace(raw)), ".")
}

func inferMeshMode(magicDNSSuffix, controlURL string) MeshNetworkMode {
	if controlURL != "" {
		if u, err := url.Parse(controlURL); err == nil && u.Hostname() != "" {
			host := strings.ToLower(u.Hostname())
			if host == "controlplane.tailscale.com" || strings.HasSuffix(host, ".tailscale.com") {
				return MeshModeTailscale
			}
			return MeshModeHeadscale
		}
	}
	if magicDNSSuffix != "" {
		if magicDNSSuffix == "ts.net" || strings.HasSuffix(magicDNSSuffix, ".ts.net") {
			return MeshModeTailscale
		}
		return MeshModeHeadscale
	}
	return MeshModeUnknown
}

type rawTailscaleNode struct {
	ID           string   `json:"ID"`
	HostName     string   `json:"HostName"`
	DNSName      string   `json:"DNSName"`
	TailscaleIPs []string `json:"TailscaleIPs"`
	Online       *bool    `json:"Online"`
	OS           string   `json:"OS"`
}

type orderedPeerMap []rawTailscaleNode

func (o *orderedPeerMap) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	tok, err := dec.Token()
	if err != nil {
		return err
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '{' {
		return errors.New("expected JSON object for Peer")
	}
	for dec.More() {
		// Read key
		if _, err := dec.Token(); err != nil {
			return err
		}
		var node rawTailscaleNode
		if err := dec.Decode(&node); err != nil {
			return err
		}
		*o = append(*o, node)
	}
	_, err = dec.Token()
	return err
}

type rawTailscaleStatus struct {
	MagicDNSSuffix string `json:"MagicDNSSuffix"`
	CurrentTailnet *struct {
		MagicDNSSuffix string `json:"MagicDNSSuffix"`
		ControlURL     string `json:"ControlURL"`
	} `json:"CurrentTailnet"`
	Self *rawTailscaleNode `json:"Self"`
	Peer orderedPeerMap    `json:"Peer"`
}

// ParseTailscaleNetworkInfo parses `tailscale status --json`, reading MagicDNSSuffix dynamically
// (never hardcoding *.ts.net), inferring Tailscale vs Headscale mode, and collecting Self + Peer nodes.
func ParseTailscaleNetworkInfo(rawJSON []byte) (TailnetNetworkInfo, error) {
	var parsed rawTailscaleStatus
	if err := json.Unmarshal(rawJSON, &parsed); err != nil {
		return TailnetNetworkInfo{}, fmt.Errorf("parse tailscale status json: %w", err)
	}

	suffix := normalizeSuffix(parsed.MagicDNSSuffix)
	var controlURL string
	if parsed.CurrentTailnet != nil {
		if suffix == "" {
			suffix = normalizeSuffix(parsed.CurrentTailnet.MagicDNSSuffix)
		}
		controlURL = strings.TrimSpace(parsed.CurrentTailnet.ControlURL)
	}

	nodes := make([]rawTailscaleNode, 0, 1+len(parsed.Peer))
	if parsed.Self != nil {
		nodes = append(nodes, *parsed.Self)
	}
	nodes = append(nodes, parsed.Peer...)

	peers := make([]TailnetPeer, 0, len(nodes))
	seen := make(map[string]struct{}, len(nodes))
	for _, node := range nodes {
		hostName := strings.TrimSpace(node.HostName)
		dnsName := strings.TrimSuffix(strings.TrimSpace(node.DNSName), ".")
		if dnsName == "" && hostName != "" && suffix != "" {
			dnsName = strings.ToLower(hostName) + "." + suffix
		}
		if dnsName == "" {
			continue
		}
		key := strings.ToLower(dnsName)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}

		id := node.ID
		if id == "" {
			id = dnsName
		}
		if hostName == "" {
			hostName = strings.SplitN(dnsName, ".", 2)[0]
		}
		online := true
		if node.Online != nil {
			online = *node.Online
		}
		ips := node.TailscaleIPs
		if ips == nil {
			ips = make([]string, 0)
		}
		peers = append(peers, TailnetPeer{
			ID:           id,
			HostName:     hostName,
			DNSName:      dnsName,
			TailscaleIPs: ips,
			Online:       online,
			OS:           node.OS,
		})
	}

	return TailnetNetworkInfo{
		Mode:           inferMeshMode(suffix, controlURL),
		MagicDNSSuffix: suffix,
		ControlURL:     controlURL,
		Peers:          peers,
	}, nil
}

// ParseTailscaleStatusJSON returns all peers (Self + Peer) parsed from `tailscale status --json`.
func ParseTailscaleStatusJSON(rawJSON []byte) ([]TailnetPeer, error) {
	info, err := ParseTailscaleNetworkInfo(rawJSON)
	if err != nil {
		return nil, err
	}
	return info.Peers, nil
}

// ClientOptions configures a TailnetDiscoveryClient.
type ClientOptions struct {
	HTTPClient          *http.Client
	Timeout             time.Duration
	TailscaleBin        string
	Ports               []int
	ExecTailscaleStatus func(ctx context.Context) ([]byte, error)
}

// Client discovers Suite services across a Tailscale or Headscale mesh network.
type Client struct {
	httpClient   *http.Client
	timeout      time.Duration
	tailscaleBin string
	ports        []int
	execStatus   func(ctx context.Context) ([]byte, error)
}

// NewClient creates a new Tailnet discovery client.
func NewClient(opts ClientOptions) *Client {
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 2500 * time.Millisecond
	}
	httpClient := opts.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: timeout}
	}
	bin := opts.TailscaleBin
	if bin == "" {
		bin = os.Getenv("TAILSCALE_BIN")
	}
	if bin == "" {
		bin = "tailscale"
	}
	ports := opts.Ports
	if len(ports) == 0 {
		ports = make([]int, len(CanonicalDiscoveryPorts))
		for i, p := range CanonicalDiscoveryPorts {
			ports[i] = p.Port
		}
	}
	return &Client{
		httpClient:   httpClient,
		timeout:      timeout,
		tailscaleBin: bin,
		ports:        ports,
		execStatus:   opts.ExecTailscaleStatus,
	}
}

// GetNetworkInfo runs `tailscale status --json` (or the injected ExecTailscaleStatus)
// and returns the active mesh mode, MagicDNSSuffix, and online peers.
func (c *Client) GetNetworkInfo(ctx context.Context) (TailnetNetworkInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	var stdout []byte
	var err error
	if c.execStatus != nil {
		stdout, err = c.execStatus(ctx)
	} else {
		stdout, err = exec.CommandContext(ctx, c.tailscaleBin, "status", "--json").Output()
	}
	if err != nil {
		return TailnetNetworkInfo{}, err
	}
	info, err := ParseTailscaleNetworkInfo(stdout)
	if err != nil {
		return TailnetNetworkInfo{}, err
	}
	online := make([]TailnetPeer, 0, len(info.Peers))
	for _, p := range info.Peers {
		if p.Online {
			online = append(online, p)
		}
	}
	info.Peers = online
	return info, nil
}

// ListTailnetPeers returns online peers in the active mesh network.
func (c *Client) ListTailnetPeers(ctx context.Context) ([]TailnetPeer, error) {
	info, err := c.GetNetworkInfo(ctx)
	if err != nil {
		return nil, err
	}
	return info.Peers, nil
}

// ProbeOptions configures ProbeBaseURL.
type ProbeOptions struct {
	PeerDNSName string
	SkipHealth  bool
}

// ProbeBaseURL fetches `/.well-known/suite-service.json`, validates it, and optionally checks healthPath.
func (c *Client) ProbeBaseURL(ctx context.Context, rawBaseURL string, opts ProbeOptions) (*DiscoveredService, error) {
	baseURL := strings.TrimRight(rawBaseURL, "/")
	started := time.Now()
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+ManifestPath, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, err
	}
	manifest, err := ParseServiceManifest(body)
	if err != nil {
		return nil, nil
	}

	healthy := true
	if !opts.SkipHealth {
		hReq, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+manifest.HealthPath, nil)
		if err != nil {
			healthy = false
		} else if hResp, err := c.httpClient.Do(hReq); err != nil {
			healthy = false
		} else {
			_, _ = io.Copy(io.Discard, io.LimitReader(hResp.Body, 16*1024))
			_ = hResp.Body.Close()
			healthy = hResp.StatusCode >= 200 && hResp.StatusCode < 300
		}
	}

	return &DiscoveredService{
		BaseURL:     baseURL,
		PeerDNSName: opts.PeerDNSName,
		Manifest:    manifest,
		Healthy:     healthy,
		LatencyMs:   time.Since(started).Milliseconds(),
	}, nil
}

// DiscoverOptions configures DiscoverBaseURLs and DiscoverTailnet.
type DiscoverOptions struct {
	Peers         []TailnetPeer
	Ports         []int
	ExtraBaseURLs []string
	AppFilter     string
	SkipHealth    bool
}

type probeTarget struct {
	url string
	dns string
}

// DiscoverBaseURLs probes an explicit list of base URLs in parallel.
func (c *Client) DiscoverBaseURLs(ctx context.Context, baseURLs []string, opts DiscoverOptions) []DiscoveredService {
	targets := make([]probeTarget, len(baseURLs))
	for i, u := range baseURLs {
		targets[i] = probeTarget{url: u}
	}
	return c.probeTargets(ctx, targets, opts.AppFilter, opts.SkipHealth)
}

// DiscoverTailnet discovers Suite services across online mesh peers and optional extra URLs.
func (c *Client) DiscoverTailnet(ctx context.Context, opts DiscoverOptions) ([]DiscoveredService, error) {
	peers := opts.Peers
	if peers == nil {
		var err error
		peers, err = c.ListTailnetPeers(ctx)
		if err != nil {
			return nil, err
		}
	}
	ports := opts.Ports
	if len(ports) == 0 {
		ports = c.ports
	}
	var targets []probeTarget
	for _, peer := range peers {
		if !peer.Online || peer.DNSName == "" {
			continue
		}
		for _, port := range ports {
			targets = append(targets, probeTarget{
				url: fmt.Sprintf("https://%s:%d", peer.DNSName, port),
				dns: peer.DNSName,
			})
		}
	}
	for _, extra := range opts.ExtraBaseURLs {
		targets = append(targets, probeTarget{url: extra})
	}
	return c.probeTargets(ctx, targets, opts.AppFilter, opts.SkipHealth), nil
}

func (c *Client) probeTargets(
	ctx context.Context,
	targets []probeTarget,
	appFilter string,
	skipHealth bool,
) []DiscoveredService {
	var (
		mu  sync.Mutex
		wg  sync.WaitGroup
		out = make([]DiscoveredService, 0)
	)
	for _, t := range targets {
		wg.Add(1)
		go func(urlStr, dns string) {
			defer wg.Done()
			svc, err := c.ProbeBaseURL(ctx, urlStr, ProbeOptions{
				PeerDNSName: dns,
				SkipHealth:  skipHealth,
			})
			if err != nil || svc == nil {
				return
			}
			if appFilter != "" {
				wantCanonical, okWant := ResolveAppID(appFilter)
				gotCanonical, okGot := ResolveAppID(svc.Manifest.App)
				if !okWant || !okGot || gotCanonical != wantCanonical {
					return
				}
			}
			mu.Lock()
			out = append(out, *svc)
			mu.Unlock()
		}(t.url, t.dns)
	}
	wg.Wait()

	sort.Slice(out, func(i, j int) bool {
		if out[i].Healthy != out[j].Healthy {
			return out[i].Healthy
		}
		return out[i].LatencyMs < out[j].LatencyMs
	})
	return out
}

// DetectMeshDNSSuffix dynamically reads MagicDNSSuffix from `tailscale status --json`.
// Returns empty string if the CLI is unavailable or unconfigured.
func DetectMeshDNSSuffix(ctx context.Context, opts ClientOptions) string {
	info, err := NewClient(opts).GetNetworkInfo(ctx)
	if err != nil {
		return ""
	}
	return info.MagicDNSSuffix
}
