# Stage 1: Build Tailwind CSS
FROM node:22-alpine AS css-builder
WORKDIR /app
COPY tailwind.config.js ./
COPY assets ./assets
COPY templates ./templates
COPY static/js ./static/js
COPY src/markdown.rs ./src/markdown.rs
RUN npx --yes tailwindcss@3.4.17 -i ./assets/css/input.css -o ./static/css/app.css --minify

# Stage 2: Build Rust binary
FROM rust:1.85-bookworm AS rust-builder
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY migrations ./migrations
COPY src ./src
COPY templates ./templates
RUN cargo build --release

# Stage 3: Minimal Runtime Image
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY --from=rust-builder /app/target/release/snowlit /app/snowlit
COPY static /app/static
COPY --from=css-builder /app/static/css/app.css /app/static/css/app.css

VOLUME ["/app/data"]
EXPOSE 3000

ENV BIND_ADDR=0.0.0.0:3000 \
    DATABASE_URL=sqlite:///app/data/blog.db?mode=rwc \
    UPLOAD_DIR=/app/data/uploads \
    RUST_LOG=snowlit=info,tower_http=info

CMD ["/app/snowlit"]
