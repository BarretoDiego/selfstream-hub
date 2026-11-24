package main

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/selfstream-hub/kit-go/discovery"
	"github.com/selfstream-hub/kit-go/pairing"
	"github.com/selfstream-hub/kit-go/server"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	host := envOr("HOST", "127.0.0.1")
	port := envOr("PORT", "8590")
	appID := envOr("APP_ID", "revela-photos")
	displayName := envOr("DISPLAY_NAME", "SelfStream Demo (Go)")
	demoURL := envOr("DEMO_PUBLIC_URL", "https://demo.mesh.invalid:8480")
	devicesFile := os.Getenv("DEVICES_FILE")
	demoMode := envOr("DEMO_MODE", "1")

	manifest, err := discovery.BuildServiceManifest(discovery.BuildManifestInput{
		App:          appID,
		DisplayName:  displayName,
		Version:      "0.1.0",
		Capabilities: []string{"pairing-v2", "demo"},
		HealthPath:   "/healthz",
		License:      discovery.DefaultLicense,
	})
	if err != nil {
		log.Fatalf("build manifest: %v", err)
	}

	pairingServer, err := pairing.NewServer(pairing.ServerOptions{
		DevicesFile: devicesFile,
	})
	if err != nil {
		log.Fatalf("init pairing server: %v", err)
	}

	handler, err := server.NewHandler(server.Options{
		Manifest:   manifest,
		Pairing:    pairingServer,
		ServerName: displayName,
		QR: &server.QRConfig{
			URLs: func() []string { return []string{demoURL} },
		},
	})
	if err != nil {
		log.Fatalf("init suite handler: %v", err)
	}

	addr := net.JoinHostPort(host, port)
	srv := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("listen %s: %v", addr, err)
	}

	log.Printf("kit-go demo-server listening on http://%s (app=%s DEMO_MODE=%s)", ln.Addr().String(), manifest.App, demoMode)

	errCh := make(chan error, 1)
	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
		close(errCh)
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		log.Printf("received %s, shutting down", sig)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	case err := <-errCh:
		if err != nil {
			log.Fatalf("server error: %v", err)
		}
	}
}
