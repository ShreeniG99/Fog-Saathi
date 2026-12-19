# FogSaathi

FogSaathi watches the group so drivers don't have to. One person shares a link, everyone taps
Start, and it stays silent until something goes wrong. No app install, no account.

## Run locally

Needs Node 22.13 or later.

```bash
npm install
npm run build      # builds the web app into dist/site
npm start          # http://localhost:4173 (SQLite, simulated SMS)
```

`npm run dev` serves the web app straight from `frontend/` through Vite instead of a build.

Open the page, tap **Try a demo ride with 3 cars**, then use the demo scenario buttons.

## Layout

| Folder | What it holds |
|---|---|
| `frontend/` | React + Vite + TypeScript PWA. Screens: create, join, lobby, start, live convoy, "I'm OK", ended. |
| `shared/` | `contract.ts` (types, events, tuning constants) and `distance.ts`, used by both sides. |
| `backend/` | Ride logic, local server (`local/`) and AWS Lambda handlers (`aws/`). |

## Frontend notes

- **Connection:** the phone asks `POST /api/v1/trips/{id}/ticket` for a one-use ticket, then opens
  the WebSocket. Drops reconnect with backoff, then ask for a fresh snapshot. Older snapshot
  versions are ignored.
- **Sharing:** a heartbeat every 15 s and at most one GPS fix every 4 s. Only the latest fix is
  kept, never a backlog, because the server rejects stale fixes anyway.
- **Stopped ahead** (main feature) is worked out on each phone: a member stopped for 10 s or more,
  this phone moving, the stopped car within 1 km ahead (by road progress, else direction of travel).
- **Voice:** the phone's built-in speech in Indian English or Hindi, unlocked by the Start tap.
- **Screen:** Wake Lock is requested at Start and again whenever the page becomes visible.

For AWS, build with `VITE_API_BASE` (HTTP API URL) and `VITE_WS_URL` (WebSocket URL) set.
The HTTP API then needs CORS for the site's origin.
