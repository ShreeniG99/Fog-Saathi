# FogSaathi — ride together, safe in the fog

FogSaathi is a live ride-convoy companion for motorcycle groups riding in fog, rain or low light. It shows every rider on a map, who is ahead, who is behind, how far apart they are, and warns the group when a rider stops unexpectedly, loses contact or needs help. The warning engine uses **Google Maps Platform** (Routes API and Places API) and runs on **AWS** with a local mode that works on one laptop without cloud.

Built for the **Winter AWS Hackathon**.

## The problem

In thick fog a rider can lose the group in seconds. A phone call is unsafe. A simple location share does not tell you:

- who is stopped and whether they are in trouble,
- how far the rider ahead really is,
- whether a stop is a real problem or just fuel,
- whether the leader is stuck in traffic.

## What FogSaathi does

| Feature | How it works |
| --- | --- |
| Live bike map | Every rider's latest high-accuracy GPS fix on a shared map. Bikes, not cars. |
| Speed and distance | Each rider sees own speed, distance left to the destination, group spread and rider count. |
| Road distance between riders | The engine posts straight-line and road distance for every pair of riders, with the road gaps to the rider ahead and behind. |
| Route to destination | The server asks Google Routes API for the driving route from the ride start to the destination and shows it on the map. |
| Live traffic | Every 60 s the server asks Google Routes API for travel time on the road ahead of each rider. Slow is 1.15× free flow, jam is 1.5×. A jam raises an alert. |
| Unexpected stop alert | A rider stopped for 60 s while most of the group is moving raises an alert. |
| No false stop alerts | If the stopped rider is within 120 m of a fuel station, restaurant or rest stop (Google Places API), the stop is treated as a planned pause. No alert is raised, and the group sees "At fuel station · Indian Oil" instead of "has stopped". |
| Break and fuel stops | The organizer (main rider) places break or fuel stops on the map. Everyone sees them and can remove them. |
| Help and check-in | A hold button sends a help request. The affected rider gets an "I'm OK" check-in. Unresolved alerts escalate after 90 s. |
| Signal loss | A 90 s heartbeat gap raises a signal alert, so a short app switch does not. Tracking resumes with a fresh GPS fix on return. |
| Line of sight ahead | The app warns a moving rider when a group member is stopped within 1 km ahead. |
| Crash and skid (experimental) | Phone motion sensors detect a hard impact with rotation and raise a possible crash or skid alert. |
| AWS cloud mode | Same backend runs on Lambda, API Gateway, DynamoDB, SQS, EventBridge, SNS, S3 and CloudFront. |

## Google Maps Platform APIs used

One key in `GOOGLE_MAPS_API_KEY` works for both:

1. **Routes API** — `computeRoutes`. Used for live traffic (with traffic aware travel time) and for the ride route to the destination.
2. **Places API (New)** — `places:searchNearby`. Used to check if a stopped rider is at a fuel station, restaurant, cafe or rest stop, so the engine does not raise a false "unexpected stop" alert.

Enable both APIs on the key in Google Cloud Console. Put the key in a `.env` file in the project root:

```
GOOGLE_MAPS_API_KEY=your key
```

`.env` is ignored by git. Without a key, traffic stays clear, no route is drawn, and the stop check is skipped (the normal stop alert still works). Demo rides never call Google.

## Architecture on AWS

The same code has two modes.

**Local mode (default):** one Node.js process serves the React app, the HTTP API and a WebSocket. Rides live in SQLite. No cloud, no account, no database server.

**AWS mode:**

- **CloudFront + S3** serve the React website and forward `/api/*` and `/ws` to one origin.
- **API Gateway HTTP API + Lambda** handle the REST API: create and join rides, locations, stops, alerts.
- **API Gateway WebSocket API + Lambda** push live snapshots and events to riders in the same ride.
- **DynamoDB** stores each ride as one versioned record, with TTL cleanup.
- **EventBridge** runs every minute and sends one **SQS** message per active ride to the tick Lambda. SQS has a dead-letter queue. The tick Lambda checks silence, stops, traffic, routes and escalation.
- **SNS + CloudWatch alarms** notify the operator of errors. Emergency SMS is simulated and shown in the UI; no real SMS is sent.

The AWS timer runs once a minute, so silence and stop checks for disconnected riders can be up to one minute late. Riders with an open WebSocket get checks on every heartbeat or location message. The venue check (Google Places) also runs from the WebSocket handler just before a stop alert would fire, so a stop at a fuel station stays a planned pause on AWS too. Demo rides poll once per second, so the demo moves at normal speed on AWS.

## Run locally

1. Install [Node.js](https://nodejs.org/) 22.13 or newer (Node 24 recommended).
2. Run:

```sh
npm ci
npm run build
npm start
```

Or on Windows, double-click **Start-FogSaathi.cmd** to run the bundled `dist/local.cjs` without installing anything. Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

3. Choose **Watch a demo ride**, tap **Start**, and try the demo buttons such as **Ravi stops**, **Ravi taps I'm OK** and **Traffic**. For a real group on one computer, choose **Create a ride**, copy the invitation and open it in two new tabs as Ravi and Surya.

To use live Google traffic, route and venue check, create `.env` with your key as shown above before `npm start` (or `node dist/local.cjs`).

## Deploy to AWS

Prerequisites: AWS CLI, AWS SAM CLI, Node.js 22+, and a named AWS profile `fogsaathi` for the target account. Keep the unrelated `default` profile untouched.

For IAM Identity Center, run `aws configure sso --profile fogsaathi` and `aws sso login --profile fogsaathi`. For an IAM access key, run `aws configure --profile fogsaathi`. Never put keys in the repository. Verify the target account with `aws sts get-caller-identity --profile fogsaathi --region ap-south-1` and record its 12-digit account ID. The deployment script requires `EXPECTED_AWS_ACCOUNT_ID` and stops if the profile points to a different account.

On Windows PowerShell, after verifying the account, run `$env:EXPECTED_AWS_ACCOUNT_ID = 'your 12-digit account ID'` and then `powershell -ExecutionPolicy Bypass -File scripts/deploy.ps1`. This validates the SAM template, shows a CloudFormation change set for confirmation, and uploads the site after the stack succeeds.

One command builds everything, deploys the backend stack and uploads the website:

```sh
EXPECTED_AWS_ACCOUNT_ID="your 12-digit account ID" GOOGLE_MAPS_API_KEY="your key" npm run deploy
```

Without a Google key, omit `GOOGLE_MAPS_API_KEY`. Set `EXPECTED_AWS_ACCOUNT_ID` every time. The script `scripts/deploy.sh` runs these steps:

1. `npm ci` and `npm run build`. This writes `dist/aws/` (six Lambda bundles) and `dist/site/` (the React website).
2. `sam deploy` creates or updates the stack `fogsaathi` in `ap-south-1` from `template.yaml`. It uploads `dist/aws/` as the code for every Lambda.
3. `aws s3 sync dist/site` uploads the website to the site bucket.
4. It prints the CloudFront URL.

You can also run the steps by hand:

```sh
npm ci
npm run build
sam deploy --guided --profile fogsaathi --region ap-south-1
BUCKET=$(aws cloudformation describe-stacks --stack-name fogsaathi --query "Stacks[0].Outputs[?OutputKey=='SiteBucketName'].OutputValue" --output text)
aws s3 sync dist/site s3://$BUCKET --delete
aws cloudformation describe-stacks --stack-name fogsaathi --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" --output text
```

Use stack name `fogsaathi`, region `ap-south-1`, and set `AlarmEmail` for alarm mail. Set `GoogleMapsApiKey` to turn on live traffic, route and venue check in AWS. The included `samconfig.toml` holds these defaults. Open the printed CloudFront URL. The website must be in the same region as the stack. To delete everything, run `sam delete --stack-name fogsaathi --region ap-south-1`.

### What the backend deploy creates

| Backend part | AWS resource | Job |
| --- | --- | --- |
| `HttpFunction` (`http.handler`) | API Gateway HTTP API | All `/api/*` calls: create and join rides, tickets, stops, alerts, help, end ride |
| `WsConnectFunction`, `WsDisconnectFunction`, `WsMessageFunction` | API Gateway WebSocket API, stage `prod` | One-use ticket check on connect, live location, heartbeat, motion events, snapshot push |
| `ScheduleFunction` (`schedule.handler`) | EventBridge rule every 1 minute | Finds ACTIVE rides in the `ActiveRidesIndex` index and sends one SQS message per ride |
| `TickFunction` (`tick.handler`) | SQS `TickQueue` with dead-letter queue `TickDlq` | Runs the engine for that ride: stops, silence, escalation, Google route, traffic and venue check |
| `RidesTable` | DynamoDB (on-demand, SSE, point-in-time recovery, TTL) | One versioned JSON record per ride, plus sockets and tickets |
| `AlarmTopic` | SNS topic + CloudWatch alarms | Alerts on Lambda errors and dead-letter queue messages |
| `SiteBucket`, `SiteDistribution` | S3 + CloudFront | Serves the website and forwards `/api/*` and `/ws` to the APIs |

The backend gets `TABLE_NAME`, `WS_ENDPOINT` and `GOOGLE_MAPS_API_KEY` from the SAM template. No `.env` file is used on AWS. IAM is scoped per function: the HTTP and WebSocket functions can only touch the table items and connections they need.

To deploy only the backend after a backend change, run `npm run build` then `sam deploy`. To deploy only a website change, run `npm run build` then `aws s3 sync dist/site s3://<SiteBucketName> --delete`.

## Tests and checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript check |
| `npm test` | 20 logic, timing and authorization tests (stops, alerts, traffic, venue check, polyline decode) |
| `npm run build` | Typecheck and build the site and bundled server |
| `npm run test:browser` | Start a temporary server and drive three browser contexts with fake GPS: join, live map, distances, stops, help, check-in, reload, leave, end, demo scenarios |

## Demo flow for judges

1. Create a ride with destination "Nandi Hills". Share the invite to two more tabs. Start the ride.
2. Show the map with three bike markers, the route to the destination, speed, distance left, group spread and pairwise distances.
3. Tap **Fuel stop** or **Break stop**, then tap the map to place it. Everyone sees it. Remove it from the ride menu.
4. Let a rider stop near a fuel station. The Google Places check marks it as a planned pause, so no false stop alert fires.
5. Let a rider stop on the road away from any venue. After 60 s the group gets an **Unexpected stop** alert and the rider gets "I'm OK".
6. Hold **Help**. Confirm the alert and check-in reach everyone.
7. Show the AWS stack: CloudFront website, HTTP and WebSocket APIs, DynamoDB rides, EventBridge + SQS tick, CloudWatch alarms.

## Limits and honest notes

- This is a hackathon prototype. Do not rely on it for road safety or emergency response.
- Browser GPS, wake lock and speech depend on the device. A locked screen or suspended tab can pause updates. The app asks for a fresh fix when the page returns and allows 90 s before "lost contact", but no web page can get GPS while the phone blocks the browser.
- The venue check uses a 120 m radius and fails open: if Google is unreachable, the normal stop alert still runs.
- Motion crash and skid checks are experimental and not calibrated.
- Emergency SMS is simulated in the UI. No real SMS or emergency dispatch is connected.
- Rides expire after 12 hours, demos after 30 minutes. 12 riders per ride. Share invites only with trusted people.
- Local SQLite is unencrypted. Use test data only.

## Phone test on private Wi-Fi

The default server listens on loopback only. For phone GPS, use a computer and phones on the same trusted network with HTTPS. You need a PEM certificate and key for your computer's LAN IP, trusted by the test devices. Keep the key outside the site folder. Do not expose this development server to the public internet.

```powershell
$env:FOG_HOST = '192.168.1.20'
$env:FOG_CERT = 'C:\certs\fogsaathi.pem'
$env:FOG_KEY = 'C:\certs\fogsaathi-key.pem'
node dist/local.cjs
```

## Code map

| Path | Responsibility |
| --- | --- |
| `frontend/src/screens/` | Home, join, lobby, start gate, live ride, ended |
| `frontend/src/components/` | Map, convoy strip, alert cards, demo panel, controls |
| `frontend/src/lib/` | API, WebSocket reconnect, convoy logic, GPS tracker, wake lock |
| `shared/contract.ts`, `shared/distance.ts` | Types, thresholds, distance helpers |
| `backend/local.ts`, `backend/local/server.ts` | Single Node server, static files, WebSocket and 1 s timer |
| `backend/service/app.ts` | Ride lifecycle, permissions, snapshots, tick, Google route/traffic/venue calls |
| `backend/domain/` | `tracking.ts` (fixes, alerts), `intelligence.ts` (convoy, motion, notifications), `monitor.ts` (intel report), `directions.ts` (Google route), `traffic.ts` (Google traffic), `places.ts` (Google venue check), `route.ts` (GPX), `demo.ts` |
| `backend/data/` | `store.ts` (Store port, Memory), `sqlite.ts` (local SQLite) |
| `backend/aws/` | HTTP and WebSocket Lambdas, schedule and tick, DynamoDB store, runtime |
| `template.yaml` | AWS SAM template |
| `tests/core.test.ts`, `tests/browser.mjs` | Automated checks |

## API flow

The organizer creates a trip with `POST /api/v1/trips`. The invite opens a preview via `GET /api/v1/invitations/{code}`. Joining uses `POST /api/v1/invitations/{code}/join`. The bearer token stays in that tab. Clients fetch `GET /api/v1/trips/{id}`, request a one-use ticket with `POST /api/v1/trips/{id}/ticket`, and open `/ws?ticket=...`.

After the organizer starts, each sharing client sends a heartbeat every 15 s and location updates about every 4 s. The server validates the sender and fix, updates that rider, runs the engine and broadcasts a versioned snapshot only to members of that ride. Dashboard actions use authenticated POST calls under the trip URL: `/start`, `/help`, `/alerts/{alertId}/acknowledge`, `/stops`, `/stops/{id}/remove`, `/stop-sharing`, `/leave`, `/end`, `/ready`, `/contact`.

## Local storage

One Node process per database. The server creates `fogsaathi.sqlite` in its working directory (set `FOG_DB` to change it). Each trip is one versioned JSON record. Closing a ride removes contacts, fixes, route and alerts from the record. Session tokens are hashed on the server.
