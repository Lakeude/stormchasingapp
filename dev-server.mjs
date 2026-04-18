/**
 * Local static server + SPC GeoJSON proxy (use if browser blocks CORS to spc.noaa.gov).
 * Run: node dev-server.mjs
 * Open: http://127.0.0.1:8787/
 */

import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8787;
const SPC_BASE = "https://www.spc.noaa.gov/products/outlook/";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function send(res, code, body, headers = {}) {
  res.writeHead(code, headers);
  res.end(body);
}

async function proxySpc(pathname, res) {
  const name = pathname.replace(/^\/proxy\/spc\//, "");
  if (!name || name.includes("..")) {
    send(res, 400, "Bad path");
    return;
  }
  const url = SPC_BASE + name;
  try {
    const r = await fetch(url);
    const buf = Buffer.from(await r.arrayBuffer());
    send(res, r.ok ? 200 : r.status, buf, {
      "Content-Type": r.headers.get("content-type") || "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=120",
    });
  } catch {
    send(res, 502, "Upstream error");
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);

  if (url.pathname.startsWith("/proxy/spc/")) {
    proxySpc(url.pathname, res);
    return;
  }

  let filePath = path.join(__dirname, decodeURIComponent(url.pathname));
  if (filePath.endsWith("/") || url.pathname === "/") {
    filePath = path.join(__dirname, "index.html");
  }

  if (!filePath.startsWith(__dirname)) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      send(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath);
    const type = MIME[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    createReadStreamSafe(filePath, res);
  });
});

function createReadStreamSafe(filePath, res) {
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => send(res, 500, "Read error"));
  stream.pipe(res);
}

server.listen(PORT, () => {
  console.log(`Storm chase app: http://127.0.0.1:${PORT}/`);
});
