# Dashboard only. Build from the repository root:
#   docker build -f deploy/docker/Dockerfile -t token-usage-dashboard:<tag> .
FROM node:24-alpine AS web
WORKDIR /web
COPY internal/dashboard/web/package.json internal/dashboard/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY internal/dashboard/web ./
RUN npm run build

FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd cmd
COPY internal internal
COPY --from=web /web/dist internal/dashboard/web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/dashboard ./cmd/dashboard

FROM alpine:3.22
COPY --from=build /out/dashboard /usr/local/bin/dashboard
USER 65534:65534
WORKDIR /tmp
ENV DASHBOARD_ADDR=0.0.0.0:8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -q -O /dev/null http://127.0.0.1:8080/api/health
ENTRYPOINT ["dashboard"]
