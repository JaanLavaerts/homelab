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
            media["media-stack<br/>Jellyfin, Seerr, *arrs, Pocket ID"]
            vpn["gluetun VPN<br/>qBittorrent, Dispatcharr, FlareSolverr"]
            actual[actualbudget]
            monitor["monitor-stack<br/>Glance, Beszel, Healthchecks"]
            tailscale[tailscale]
        end
        cron["cron: backup, backup check,<br/>git auto-push, docker cleanup"]
    end

    media --- vpn
    cron -->|pings| monitor
    cron -->|rclone, encrypted| b2[(Backblaze B2)]
    cron -->|push| gh[(GitHub)]
```

## Cron jobs

Each host script has its cron line in its header.

| Job | Crontab | Schedule |
|---|---|---|
| `backup-script.sh`: snapshot stack data, upload to B2 | root | daily 04:00 |
| `backup-check.sh`: verify B2 copy matches the snapshot | root | Sun 06:00 |
| `git-autopush.sh`: commit and push config changes | jaan | daily 05:00 |
| Docker cleanup (`docker image prune`, `builder prune`) | jaan | Mon 05:00 |

Every job reports to Healthchecks (`http://192.168.1.10:8001`).