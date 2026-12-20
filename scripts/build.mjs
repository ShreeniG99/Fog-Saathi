import { build as buildBackend } from "esbuild";
import { build as buildSite } from "vite";
import { mkdir, rm, writeFile } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });

const node = {
  platform: "node",
  format: "cjs",
  bundle: true,
  target: "node22",
  legalComments: "eof",
};

// Local single-process build.
await buildBackend({
  ...node,
  entryPoints: ["backend/local.ts"],
  outfile: "dist/local.cjs",
  external: ["vite", "bufferutil", "utf-8-validate"],
});

// AWS Lambda handlers. One folder (dist/aws) is the CodeUri for every function.
await mkdir("dist/aws", { recursive: true });
const handlers = {
  http: "backend/aws/http.ts",
  wsConnect: "backend/aws/ws.ts",
  wsDisconnect: "backend/aws/ws.ts",
  wsMessage: "backend/aws/ws.ts",
  schedule: "backend/aws/schedule.ts",
  tick: "backend/aws/tick.ts",
};
for (const [name, entry] of Object.entries(handlers)) {
  const exportName =
    name === "http"
      ? "handler"
      : name === "schedule" || name === "tick"
        ? "handler"
        : name === "wsConnect"
          ? "connect"
          : name === "wsDisconnect"
            ? "disconnect"
            : "message";
  await buildBackend({
    ...node,
    entryPoints: [entry],
    outfile: `dist/aws/${name}.js`,
    ...(exportName === "handler"
      ? {}
      : {
          footer: {
            js: `module.exports.handler = module.exports.${exportName};`,
          },
        }),
  });
}
await writeFile("dist/aws/package.json", JSON.stringify({ type: "commonjs" }));

await buildSite({
  root: "frontend",
  esbuild: { jsx: "automatic" },
  build: { outDir: "../dist/site", emptyOutDir: true },
});
