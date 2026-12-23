// Minimal, dependency-free Markdown renderer for the repository docs.

export function escapeHtml(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** Resolves a relative link against the directory of `basePath` (posix). */
export function resolveRelative(basePath, href) {
    const parts = basePath.split("/").slice(0, -1);
    for (const seg of href.split("/")) {
        if (seg === "..") parts.pop();
        else if (seg !== "." && seg !== "") parts.push(seg);
    }
    return parts.join("/");
}

const DOC_PATH = /^docs\/[^\s`]+\.md$/;

export function renderInline(text, ctx = {}) {
    const codes = [];
    let s = String(text ?? "").replace(/`([^`]+)`/g, (_m, code) => {
        const trimmed = code.trim();
        const html = DOC_PATH.test(trimmed)
            ? `<a href="#" class="doc-link" data-doc="${escapeHtml(trimmed)}"><code>${escapeHtml(code)}</code></a>`
            : `<code>${escapeHtml(code)}</code>`;
        codes.push(html);
        return `\u0000${codes.length - 1}\u0000`;
    });
    s = escapeHtml(s)
        .replace(/&amp;#124;/g, "|")
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
            const raw = href.replace(/&amp;/g, "&");
            if (/^https?:\/\//i.test(raw)) {
                return `<a href="${escapeHtml(raw)}" target="_blank" rel="noreferrer noopener">${label}</a>`;
            }
            const [file, anchor] = raw.split("#");
            if (file.toLowerCase().endsWith(".md") && ctx.basePath) {
                const target = resolveRelative(ctx.basePath, file);
                return `<a href="#" class="doc-link" data-doc="${escapeHtml(target)}"${anchor ? ` data-anchor="${escapeHtml(anchor)}"` : ""}>${label}</a>`;
            }
            if (!file && anchor) return `<a href="#" class="anchor-link" data-anchor="${escapeHtml(anchor)}">${label}</a>`;
            return `<span class="plain-link" title="${escapeHtml(raw)}">${label}</span>`;
        })
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
        .replace(/&lt;br\s*\/?&gt;/gi, "<br>");
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => codes[Number(i)]);
}

function slug(text) {
    return String(text).trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-");
}

function splitCells(line) {
    let s = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    const cells = [];
    let cur = "";
    let inCode = false;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
        if (ch === "`") inCode = !inCode;
        if (ch === "|" && !inCode) { cells.push(cur.trim()); cur = ""; continue; }
        cur += ch;
    }
    cells.push(cur.trim());
    return cells;
}

const isTableSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line ?? "");

export function renderMarkdown(markdown, ctx = {}) {
    const lines = String(markdown ?? "").split(/\r?\n/);
    const out = [];
    const inline = (t) => renderInline(t, ctx);
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        const fence = /^\s*```\s*([\w-]*)/.exec(line);
        if (fence) {
            const lang = fence[1];
            const body = [];
            i++;
            while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
            i++;
            const label = lang === "mermaid" ? `<div class="code-label">Mermaid 図（ソース）</div>` : lang ? `<div class="code-label">${escapeHtml(lang)}</div>` : "";
            out.push(`<div class="code-block${lang === "mermaid" ? " mermaid" : ""}">${label}<pre><code>${escapeHtml(body.join("\n"))}</code></pre></div>`);
            continue;
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line);
        if (heading) {
            const level = heading[1].length;
            out.push(`<h${level} id="${escapeHtml(slug(heading[2]))}">${inline(heading[2])}</h${level}>`);
            i++;
            continue;
        }
        if (line.trim().startsWith("|") && isTableSep(lines[i + 1])) {
            const headers = splitCells(line);
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(splitCells(lines[i++]));
            out.push(
                `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>` +
                rows.map((r) => `<tr>${headers.map((_h, k) => `<td>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("") +
                `</tbody></table></div>`,
            );
            continue;
        }
        if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
        if (/^\s*>/.test(line)) {
            const body = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
            out.push(`<blockquote>${renderMarkdown(body.join("\n"), ctx)}</blockquote>`);
            continue;
        }
        if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
            out.push(renderList(lines, i, ctx, (next) => { i = next; }));
            continue;
        }
        if (!line.trim()) { i++; continue; }
        const para = [];
        while (
            i < lines.length && lines[i].trim() &&
            !/^(#{1,6})\s|^\s*```|^\s*([-*+]|\d+\.)\s+|^\s*>/.test(lines[i]) &&
            !(lines[i].trim().startsWith("|") && isTableSep(lines[i + 1]))
        ) para.push(lines[i++].trim());
        out.push(`<p>${inline(para.join(" "))}</p>`);
    }
    return out.join("\n");
}

function renderList(lines, start, ctx, setIndex) {
    const indentOf = (l) => /^(\s*)/.exec(l)[1].length;
    const baseIndent = indentOf(lines[start]);
    const ordered = /^\s*\d+\./.test(lines[start]);
    const items = [];
    let i = start;
    while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) {
            if (i + 1 < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i + 1]) && indentOf(lines[i + 1]) >= baseIndent) { i++; continue; }
            break;
        }
        const indent = indentOf(l);
        const m = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(l);
        if (m && indent === baseIndent) {
            items.push({ text: m[2], children: [] });
            i++;
        } else if (indent > baseIndent && items.length) {
            if (m) {
                const sub = renderList(lines, i, ctx, (next) => { i = next; });
                items[items.length - 1].children.push(sub);
            } else {
                items[items.length - 1].text += " " + l.trim();
                i++;
            }
        } else break;
    }
    setIndex(i);
    const tag = ordered ? "ol" : "ul";
    const body = items.map(({ text, children }) => {
        const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
        const content = task
            ? `<span class="task ${task[1] === " " ? "" : "done"}">${task[1] === " " ? "☐" : "☑"}</span> ${renderInline(task[2], ctx)}`
            : renderInline(text, ctx);
        return `<li${task ? ' class="task-item"' : ""}>${content}${children.join("")}</li>`;
    }).join("");
    return `<${tag}>${body}</${tag}>`;
}
