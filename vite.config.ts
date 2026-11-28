import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const host = process.env.TAURI_DEV_HOST;
const repoRoot = path.resolve(__dirname);

function devCollector(): Plugin {
  return {
    name: "tokpulse-dev-collector",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__tokpulse/file", (req, res) => {
        const url = new URL(req.url ?? "", "http://localhost");
        const name = url.searchParams.get("name") ?? "";
        const scope = url.searchParams.get("scope") === "tokpulse" ? ".tokpulse" : ".tokei";
        if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,79}$/.test(name)) {
          res.statusCode = 400;
          res.end();
          return;
        }
        fs.readFile(path.join(os.homedir(), scope, name), (err, data) => {
          res.statusCode = err ? 404 : 200;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(err ? "" : data);
        });
      });
      server.middlewares.use("/__tokpulse/collect", (req, res) => {
        const url = new URL(req.url ?? "", "http://localhost");
        const args = url.searchParams.getAll("arg");
        const python = process.env.TOKPULSE_PYTHON || process.env.TOKEI_PYTHON || (process.platform === "win32" ? "python" : "python3");
        const child = spawn(python, [path.join(repoRoot, "collector", "usage.30s.py"), ...args], {
          env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
        });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
        child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
        child.on("close", (code) => {
          res.statusCode = code === 0 ? 200 : 500;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(Buffer.concat(code === 0 ? out : err));
        });
      });
    },
  };
}

export default defineConfig(() => ({
  plugins: [react(), devCollector()],
  clearScreen: false,
  build: { manifest: true },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
    fs: { allow: [repoRoot] },
  },
}));
