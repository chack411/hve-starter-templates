import { readFile } from "node:fs/promises";
import { createCanvas, CanvasError, joinSession } from "@microsoft/copilot-sdk/extension";
import manifest from "./extension.json" with { type: "json" };
import { resolveDocPath, startDashboardServer } from "./server.mjs";
import { compactSummary, summarizeStatus } from "./public/parse.mjs";

const DEFAULT_STATUS = "docs/project-status.md";
const instances = new Map(); // instanceId -> { server, rootDir, statusPath }

const rootOf = (ctx) => ctx.workingDirectory ?? process.cwd();

function requireInstance(instanceId) {
    const entry = instances.get(instanceId);
    if (!entry) throw new CanvasError("not_open", "このキャンバスは開かれていません。先に open_canvas を呼んでください。");
    return entry;
}

const actionHandlers = {
    refresh: async ({ instanceId }) => {
        requireInstance(instanceId).server.refresh();
        return { refreshed: true };
    },
    show_document: async ({ instanceId, input }) => {
        const entry = requireInstance(instanceId);
        const abs = resolveDocPath(entry.rootDir, input.path);
        if (!abs) throw new CanvasError("invalid_path", "docs/ 配下の .md だけ表示できます。");
        try {
            await readFile(abs);
        } catch {
            throw new CanvasError("not_found", `文書が見つかりません: ${input.path}`);
        }
        entry.server.show(input.path);
        return { shown: input.path };
    },
    get_summary: async ({ instanceId }) => {
        const entry = requireInstance(instanceId);
        const abs = resolveDocPath(entry.rootDir, entry.statusPath);
        let markdown;
        try {
            markdown = await readFile(abs, "utf8");
        } catch {
            throw new CanvasError("not_found", `進捗表が見つかりません: ${entry.statusPath}`);
        }
        return compactSummary(summarizeStatus(markdown));
    },
};

const [declaration] = manifest.canvases;

await joinSession({
    canvases: {
        definitions: [
            createCanvas({
                ...declaration,
                actions: declaration.actions.map((action) => ({ ...action, handler: actionHandlers[action.name] })),
                open: async (ctx) => {
                    const rootDir = rootOf(ctx);
                    const statusPath = ctx.input?.statusPath ?? DEFAULT_STATUS;
                    let entry = instances.get(ctx.instanceId);
                    if (entry && (entry.rootDir !== rootDir || entry.statusPath !== statusPath)) {
                        await entry.server.close();
                        instances.delete(ctx.instanceId);
                        entry = undefined;
                    }
                    if (!entry) {
                        const created = { rootDir, statusPath, session: ctx.session };
                        created.server = await startDashboardServer({
                            rootDir,
                            statusPath,
                            initialDocument: ctx.input?.document,
                            // Read the session at send time: rehydration may hand us a newer handle.
                            onSend: (prompt) => created.session.send({ prompt }),
                        });
                        entry = created;
                        instances.set(ctx.instanceId, entry);
                    } else {
                        entry.session = ctx.session;
                        if (ctx.input?.document) entry.server.show(ctx.input.document);
                    }
                    return { url: entry.server.url, title: "HVE 進捗ダッシュボード", status: statusPath };
                },
                onClose: async (ctx) => {
                    const entry = instances.get(ctx.instanceId);
                    if (entry) {
                        instances.delete(ctx.instanceId);
                        await entry.server.close();
                    }
                },
            }),
        ],
    },
});
