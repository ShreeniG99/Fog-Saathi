import { createServer, type RequestListener } from "node:http";
import { createServer as secureServer } from "node:https";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { App, parse, errorResult } from "../service/app.ts";
import { Database } from "../data/sqlite.ts";

// Load local .env key=value pairs when present. Real env vars take priority.
try {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, "");
  }
} catch {}

const db = new Database(process.env.FOG_DB || "fogsaathi.sqlite"),
  clients = new Map<string, WebSocket>();
const app = new App(db, {
  async push(id, data) {
    const client = clients.get(id);
    if (client?.readyState === WebSocket.OPEN)
      client.send(JSON.stringify(data));
  },
});
setInterval(() => {
  for (const [id, t] of db.trips) {
    if (
      t.status === "ACTIVE" &&
      t.expiresAt > Date.now() / 1000 &&
      t.states.length
    )
      void app.tick(id).catch(() => console.error("Ride check failed"));
  }
}, 1000).unref();
setInterval(() => db.cleanup(), 60000).unref();
const root = resolve("dist/site");
const mime: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
async function main() {
  const vite = process.argv.includes("--dev")
    ? await (
        await import("vite")
      ).createServer({
        root: "frontend",
        esbuild: { jsx: "automatic" },
        server: {
          middlewareMode: true,
          hmr: false,
          fs: {
            allow: [
              resolve("frontend"),
              resolve("shared"),
              resolve("node_modules"),
            ],
            deny: [
              ".env",
              ".env.*",
              "*.{crt,pem}",
              "**/.git/**",
              "**/*.sqlite*",
            ],
          },
        },
      })
    : null;
  const lan = !!(process.env.FOG_CERT && process.env.FOG_KEY);
  if (vite && lan) throw Error("Use a built site for trusted LAN testing.");
  const handle: RequestListener = async (req, res) => {
    if (
      !lan &&
      !/^(localhost|127[.]0[.]0[.]1)(:\d+)?$/i.test(req.headers.host || "")
    ) {
      res.writeHead(403).end();
      return;
    }
    if (
      req.headers.origin &&
      (lan ? "https://" : "http://") + req.headers.host !== req.headers.origin
    ) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cache-Control", "no-store");
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        res.setHeader("Content-Type", "application/json");
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 100000) break;
        }
        const result = await app.api(
          req.method!,
          url.pathname,
          req.headers.authorization,
          parse(body),
        );
        res.end(JSON.stringify(result));
        return;
      }
      if (vite) {
        vite.middlewares(req, res);
        return;
      }
      const path = resolve(
        root,
        "." +
          (url.pathname === "/" || /^\/(join|ride)\//.test(url.pathname)
            ? "/index.html"
            : url.pathname),
      );
      if (!path.startsWith(root + sep)) {
        res.writeHead(404).end();
        return;
      }
      try {
        const buf = await readFile(path);
        res
          .writeHead(200, {
            "Content-Type": mime[extname(path)] || "application/octet-stream",
          })
          .end(buf);
      } catch {
        res.writeHead(404).end("Not found");
      }
    } catch (e) {
      const err = errorResult(e);
      res.writeHead(err.status).end(JSON.stringify(err));
    }
  };
  const server = lan
    ? secureServer(
        {
          cert: await readFile(process.env.FOG_CERT!),
          key: await readFile(process.env.FOG_KEY!),
        },
        handle,
      )
    : createServer(handle);
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on("upgrade", async (req, socket, head) => {
    const id = randomUUID();
    try {
      const url = new URL(req.url!, "http://localhost");
      if (
        url.pathname !== "/ws" ||
        (req.headers.origin &&
          new URL(req.headers.origin).host !== req.headers.host)
      )
        throw Error();
      await app.connect(url.searchParams.get("ticket") || "", id);
      ws.handleUpgrade(req, socket, head, (c) => {
        clients.set(id, c);
        c.on("error", () => c.terminate());
        c.on("close", () => {
          clients.delete(id);
          void db.take(id);
        });
        // Preserve message order when an opt-in heartbeat and first fix arrive together.
        let queue = Promise.resolve();
        c.on("message", (b) => {
          queue = queue.then(async () => {
            if (c.readyState !== WebSocket.OPEN) return;
            try {
              await app.message(id, parse(b.toString()));
            } catch (e) {
              if (c.readyState === WebSocket.OPEN)
                c.send(JSON.stringify({ type: "ERROR", ...errorResult(e) }));
            }
          });
        });
      });
    } catch {
      socket.destroy();
    }
  });
  const port = Number(process.env.PORT || 4173);
  const host = lan ? process.env.FOG_HOST : "127.0.0.1";
  if (!host) throw Error("Set FOG_HOST to your LAN IP.");
  server.listen(port, host, () => {
    const bound = server.address();
    const address =
      (lan ? "https://" : "http://") +
      host +
      ":" +
      (bound && typeof bound === "object" ? bound.port : port);
    console.log("FogSaathi local  " + address + "  (SQLite)");
    if (process.platform === "win32" && process.argv.includes("--open") && !lan)
      execFile("rundll32.exe", ["url.dll,FileProtocolHandler", address]);
  });
}
void main();
