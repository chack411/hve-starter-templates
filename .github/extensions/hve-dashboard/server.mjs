import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { watch } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promptForChoice, summarizeStatus } from "./public/parse.mjs";

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const ASSETS = {
    "/": ["index.html", "text/html; charset=utf-8"],
    "/app.mjs": ["app.mjs", "text/javascript; charset=utf-8"],
    "/parse.mjs": ["parse.mjs", "text/javascript; charset=utf-8"],
    "/markdown.mjs": ["markdown.mjs", "text/javascript; charset=utf-8"],
    "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};
const SKIPPED_DIRS = new Set(["templates", "examples"]);
const MAX_BODY_BYTES = 4096;
const SEND_COOLDOWN_MS = 3000;

function sameSecret(a, b) {
    const x = Buffer.from(String(a ?? ""));
    const y = Buffer.from(String(b ?? ""));
    return x.length === y.length && timingSafeEqual(x, y);
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(Object.assign(new Error("リクエストが大きすぎます"), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
            catch { reject(Object.assign(new Error("JSON の形式が正しくありません"), { status: 400 })); }
        });
        req.on("error", reject);
    });
}

/** Resolves a repo-relative docs/*.md path, rejecting anything outside docs/. */
export function resolveDocPath(rootDir, relPath) {
    const docsDir = path.resolve(rootDir, "docs");
    if (typeof relPath !== "string" || !relPath.toLowerCase().endsWith(".md")) return null;
    const abs = path.resolve(rootDir, relPath.replace(/\\/g, "/"));
    return abs.startsWith(docsDir + path.sep) ? abs : null;
}

export async function listDocs(rootDir) {
    const docsDir = path.resolve(rootDir, "docs");
    const out = [];
    async function walk(dir) {
        let entries;
        try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) {
                if (dir === docsDir && SKIPPED_DIRS.has(e.name)) continue;
                await walk(abs);
            } else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) {
                const s = await stat(abs);
                out.push({ path: path.relative(rootDir, abs).split(path.sep).join("/"), mtime: s.mtimeMs, size: s.size });
            }
        }
    }
    await walk(docsDir);
    return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * `onSend(prompt)` is optional. When omitted (standalone browser mode) the send endpoint is disabled.
 */
export async function startDashboardServer({ rootDir, statusPath, initialDocument, onSend }) {
    const sendToken = randomBytes(32).toString("hex");
    let expectedHost = null;
    let sending = false;
    let lastSentAt = 0;
    const clients = new Set();
    let lastShow = initialDocument ?? null;
    const broadcast = (event, data) => {
        const msg = `event: ${event}\ndata: ${JSON.stringify(data ?? {})}\n\n`;
        for (const res of clients) res.write(msg);
    };

    let watcher = null;
    let debounce;
    try {
        watcher = watch(path.resolve(rootDir, "docs"), { recursive: true }, (_type, file) => {
            clearTimeout(debounce);
            debounce = setTimeout(() => broadcast("changed", { file: file ? String(file).split(path.sep).join("/") : null }), 250);
        });
    } catch {
        // No docs/ directory yet; the page still works and the refresh action reloads it.
    }

    const send = (res, code, type, body) => {
        res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        res.end(body);
    };

    const server = createServer(async (req, res) => {
        try {
            // Reject DNS-rebinding style requests that reach the loopback port under another host name.
            if (req.headers.host !== expectedHost) return send(res, 403, "text/plain", "Forbidden");
            const url = new URL(req.url, `http://${expectedHost}`);
            const asset = ASSETS[url.pathname];
            if (url.pathname === "/api/send") {
                if (req.method !== "POST") return send(res, 405, "text/plain", "Method Not Allowed");
                return await handleSend(req, res);
            }
            if (req.method !== "GET") return send(res, 405, "text/plain", "Method Not Allowed");
            if (asset) return send(res, 200, asset[1], await readFile(path.join(publicDir, asset[0])));
            if (url.pathname === "/api/config") {
                return send(res, 200, "application/json", JSON.stringify({ statusPath, initialDocument: lastShow, canSend: Boolean(onSend), sendToken: onSend ? sendToken : null }));
            }
            if (url.pathname === "/api/docs") {
                return send(res, 200, "application/json", JSON.stringify(await listDocs(rootDir)));
            }
            if (url.pathname === "/api/file") {
                const abs = resolveDocPath(rootDir, url.searchParams.get("path"));
                if (!abs) return send(res, 400, "text/plain", "docs/ 配下の .md だけ表示できます");
                try {
                    return send(res, 200, "text/markdown; charset=utf-8", await readFile(abs, "utf8"));
                } catch {
                    return send(res, 404, "text/plain", "文書が見つかりません");
                }
            }
            if (url.pathname === "/events") {
                res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
                res.write(": connected\n\n");
                clients.add(res);
                req.on("close", () => clients.delete(res));
                return;
            }
            send(res, 404, "text/plain", "Not Found");
        } catch (err) {
            send(res, 500, "text/plain", String(err?.message ?? err));
        }
    });

    async function handleSend(req, res) {
        const json = (code, body) => send(res, code, "application/json", JSON.stringify(body));
        if (!onSend) return json(404, { error: "このダッシュボードは Copilot のセッションにつながっていません。キャンバスとして開いてください。" });
        const origin = req.headers.origin;
        if (origin && origin !== `http://${expectedHost}`) return json(403, { error: "送信元が正しくありません" });
        const fetchSite = req.headers["sec-fetch-site"];
        if (fetchSite && fetchSite !== "same-origin") return json(403, { error: "送信元が正しくありません" });
        if (!sameSecret(req.headers["x-dashboard-token"], sendToken)) return json(403, { error: "合言葉が正しくありません。画面を再読み込みしてください" });
        if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return json(415, { error: "Content-Type は application/json にしてください" });

        let body;
        try { body = await readJsonBody(req); } catch (err) { return json(err.status ?? 400, { error: err.message }); }
        const choice = typeof body?.choice === "string" ? body.choice : "";

        let markdown;
        try { markdown = await readFile(resolveDocPath(rootDir, statusPath), "utf8"); } catch { return json(404, { error: "進捗表が見つかりません" }); }
        const summary = summarizeStatus(markdown);
        if (!summary.hilActive) return json(409, { error: "現在、入力待ち（HIL）はありません" });
        const prompt = promptForChoice(summary, choice);
        if (!prompt) return json(400, { error: "進捗表にない選択肢です" });
        if (typeof body.expectedPrompt === "string" && body.expectedPrompt !== prompt) {
            return json(409, { error: "進捗表が更新されました。内容を確認してからもう一度送ってください", prompt });
        }

        if (sending || Date.now() - lastSentAt < SEND_COOLDOWN_MS) return json(429, { error: "送信したばかりです。少し待ってください" });
        sending = true;
        try {
            await onSend(prompt);
            lastSentAt = Date.now();
            return json(200, { sent: true, choice, prompt });
        } catch (err) {
            return json(502, { error: `Copilot に送れませんでした: ${err?.message ?? err}` });
        } finally {
            sending = false;
        }
    }

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    expectedHost = `127.0.0.1:${port}`;

    return {
        url: `http://127.0.0.1:${port}/`,
        refresh: () => broadcast("changed", { file: null }),
        show: (docPath) => { lastShow = docPath; broadcast("show", { path: docPath }); },
        close: () => new Promise((resolve) => {
            clearTimeout(debounce);
            watcher?.close();
            for (const res of clients) res.end();
            clients.clear();
            server.close(() => resolve());
        }),
    };
}
