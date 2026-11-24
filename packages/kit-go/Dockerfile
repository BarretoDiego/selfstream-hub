# syntax=docker/dockerfile:1

FROM golang:1.22-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/demo-server ./cmd/demo-server

FROM scratch
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /out/demo-server /demo-server
ENV HOST=0.0.0.0 PORT=8590 DEMO_MODE=1
EXPOSE 8590
ENTRYPOINT ["/demo-server"]
