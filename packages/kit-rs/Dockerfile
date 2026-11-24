# syntax=docker/dockerfile:1

FROM rust:1-alpine AS builder
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml ./
COPY src ./src
COPY examples ./examples
RUN cargo build --release --example demo_server --features axum

FROM scratch
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /src/target/release/examples/demo_server /demo-server
ENV HOST=0.0.0.0 PORT=8591 DEMO_MODE=1
EXPOSE 8591
ENTRYPOINT ["/demo-server"]
