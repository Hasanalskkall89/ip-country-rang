# IP Country Range

![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-6DA55F?logo=node.js)
![Express](https://img.shields.io/badge/express-server-000000?logo=express)
![Offline](https://img.shields.io/badge/offline-lookup-informational)

> Lightweight local resolver that downloads IP2Location LITE (IPv4 + IPv6), caches the ranges, and exposes both CLI and HTTP APIs to map any IP to a country code without third-party requests.

## Quick start

```bash
npm install
npm run download:ip2location
npm start
```

- `npm run download:ip2location`: fetches & unpacks the latest IPv4/IPv6 CSV files into `data/`.
- `npm start`: runs the Express server with the `/lookup` endpoint; first boot warms up the cache.

## CLI lookup

```bash
node src/cli.js 1.1.1.1
node src/cli.js "2606:4700:4700::1111"
```
Optionally pass custom file paths:
```bash
node src/cli.js 8.8.8.8 ./data/custom_v4.csv ./data/custom_v6.csv
```

## HTTP API

- `POST /lookup` with JSON `{ "ip": "8.8.8.8" }` → returns `{ found, countryCode, countryName, rangeStart, rangeEnd }`.
- `GET /health` → shows which datasets are loaded.

## Scheduler

A cron job (`IP_DATA_CRON`, default first day of month) reruns the downloader script to keep CSVs fresh. Override storage paths via:
- `IP_DATA_V4_FILE`, `IP_DATA_V6_FILE`
- fallback `IP_DATA_FILE` (legacy single-file mode)

## Roadmap ideas

- Accuracy upgrades (MaxMind/DB-IP integration or multi-source voting)
- Optional auth & rate limiting on the API
- Docker image with baked monthly snapshots
