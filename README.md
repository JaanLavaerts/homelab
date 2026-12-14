# Homelab

Docker Compose stacks for my home server, managed through [Dockhand](https://github.com/Finsys/dockhand). This repo holds only compose files, `.env.example` files, Glance config, the `game-request` app source and host scripts. It contains no data or secrets.

## Architecture

```mermaid
flowchart LR
    users((Internet)) -->|Cloudflare Tunnel| media & actual
    tailnet((Tailnet)) --> tailscale

    subgraph host[Home server]
        dockhand[Dockhand] -.manages.-> stacks
        subgraph stacks[Stacks]
            media["media-stack<br/>Jellyfin, Qbittorrent, *arrs, Pocket ID..."]
            vpn["gluetun VPN<br/>qBittorrent, Dispatcharr, FlareSolverr"]
            actual[actualbudget]
            monitor["monitor-stack<br/>Glance, Beszel, Healthchecks..."]
            tailscale[tailscale]
        end
        cron["cron: backup, backup check,<br/>git auto-push, docker cleanup"]
    end

    media --- vpn
    cron -->|pings| monitor
    cron -->|rclone, encrypted| b2[(Backblaze B2)]
    cron -->|push| gh[(GitHub)]
```

## Containers

### Media stack

| Container | What it does |
|---|---|
| [gluetun](https://github.com/passteque/gluetun) | VPN client; qBittorrent, Dispatcharr and FlareSolverr route through it |
| [qbittorrent](https://github.com/qbittorrent/qBittorrent) | Torrent client |
| [dispatcharr](https://github.com/Dispatcharr/Dispatcharr) | IPTV stream and EPG manager |
| [flaresolverr](https://github.com/FlareSolverr/FlareSolverr) | Bypasses Cloudflare challenges for indexers |
| [prowlarr](https://github.com/Prowlarr/Prowlarr) | Indexer manager for the *arrs |
| [jackett](https://github.com/Jackett/Jackett) | Indexer proxy |
| [radarr](https://github.com/Radarr/Radarr) | Movie downloads |
| [sonarr](https://github.com/Sonarr/Sonarr) | TV show downloads |
| [bazarr](https://github.com/morpheus65535/bazarr) | Subtitle downloads |
| [sportarr](https://github.com/Sportarr/Sportarr) | Sports event downloads |
| [game-request](stacks/media-stack/game-request) | Custom web app to browse and grab sports games via Sportarr |
| [seerr](https://github.com/seerr-team/seerr) | Media request portal |
| [jellyfin](https://github.com/jellyfin/jellyfin) | Media server |
| [calibre-web-automated](https://github.com/crocodilestick/Calibre-Web-Automated) | Ebook library (Calibre-Web fork): upload, read, convert; auto-imports and fetches metadata (incl. Hardcover) for books dropped in `/JaanNAS/books-ingest` |
| [tracearr](https://github.com/connorgallopo/Tracearr) | Jellyfin stream and user tracking |
| [pocket-id](https://github.com/pocket-id/pocket-id) | OIDC / passkey login provider |
| [cloudflared](https://github.com/cloudflare/cloudflared) | Cloudflare Tunnel for public access |

### Monitor stack

| Container | What it does |
|---|---|
| [glance](https://github.com/glanceapp/glance) | Homepage dashboard |
| [beszel](https://github.com/henrygd/beszel) | Server metrics dashboard |
| [beszel-agent](https://github.com/henrygd/beszel) | Collects host metrics for Beszel |
| [healthchecks](https://github.com/healthchecks/healthchecks) | Cron job monitoring |

### Other

| Container | What it does |
|---|---|
| [dockhand](https://github.com/Finsys/dockhand) | Web UI to manage the Docker stacks (repo root) |
| [actual](https://github.com/actualbudget/actual) | Actual Budget personal finance app |
| [cloudflared](https://github.com/cloudflare/cloudflared) | Cloudflare Tunnel for Actual |
| [tailscale](https://github.com/tailscale/tailscale) | Remote access to the server over the tailnet |

## Cron jobs

Each host script has its cron line in its header.

| Job | Crontab | Schedule |
|---|---|---|
| `backup-script.sh`: snapshot stack data, upload to B2 | root | daily 04:00 |
| `backup-check.sh`: verify B2 copy matches the snapshot | root | Sun 06:00 |
| `git-autopush.sh`: commit and push config changes | jaan | daily 05:00 |
| Docker cleanup (`docker image prune`, `builder prune`) | jaan | Mon 05:00 |

Every job reports to Healthchecks (`http://192.168.1.10:8001`).