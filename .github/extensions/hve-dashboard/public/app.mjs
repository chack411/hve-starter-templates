import { promptForChoice, recommendedChoiceKey, stripCode, summarizeStatus } from "./parse.mjs";
import { escapeHtml, renderInline, renderMarkdown } from "./markdown.mjs";

// Output paths per process, from .github/skills/artifact-workflow/SKILL.md > Processes.
const PHASE_DOCS = {
    "開始準備": ["docs/project/project-brief.md", "docs/project/source-register.md", "docs/project/decision-log.md", "docs/project/risk-register.md", "docs/project/traceability-matrix.md"],
    "調査": ["docs/research/01-market-landscape.md", "docs/research/02-alternatives.md", "docs/research/03-industry-patterns.md", "docs/project/source-register.md"],
    "現状整理": ["docs/research/04-current-state.md", "docs/requirements/kpi-catalog.md"],
    "作るものの決定": ["docs/requirements/product-requirements.md", "docs/requirements/mvp-prioritization.md"],
    "設計": ["docs/architecture/"],
    "実装準備": ["docs/delivery/delivery-plan.md", "docs/delivery/test-strategy.md", "docs/delivery/tasks/"],
    "実装": ["docs/delivery/tasks/"],
    "クラウド構成": ["docs/delivery/deployment-plan.md"],
    "最終確認": [],
};

const FOLDER_LABELS = {
    project: "プロジェクト",
    research: "調査・現状",
    requirements: "要件",
    architecture: "設計",
    delivery: "実装準備・デプロイ",
    "": "docs 直下",
};

const state = {
    config: { statusPath: "docs/project-status.md" },
    docs: [],
    summary: null,
    current: null,
    history: [],
    logFilter: "all",
    selectedChoice: null,
    sendStatus: "idle",
    sentChoice: null,
};

const $ = (id) => document.getElementById(id);

function stateClass(text) {
    const t = stripCode(text);
    if (/^完了|^終了/.test(t)) return "ok";
    if (/仮完了/.test(t)) return "soft";
    if (/作業中|実行中/.test(t)) return "active";
    if (/入力待ち|確認待ち/.test(t)) return "wait";
    if (/差し戻し/.test(t)) return "bad";
    if (/対象外/.test(t)) return "skip";
    return "idle";
}

const chip = (text) => `<span class="chip ${stateClass(text)}">${escapeHtml(stripCode(text) || "—")}</span>`;
const cell = (text) => renderInline(text ?? "");

function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 2200);
}

async function fetchText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(await res.text());
    return res.text();
}

function docsForPhase(phase) {
    const patterns = PHASE_DOCS[stripCode(phase)] ?? [];
    const existing = new Set(state.docs.map((d) => d.path));
    const found = [];
    for (const p of patterns) {
        if (p.endsWith("/")) state.docs.filter((d) => d.path.startsWith(p) && !d.path.endsWith("/README.md")).forEach((d) => found.push({ path: d.path, exists: true }));
        else found.push({ path: p, exists: existing.has(p) });
    }
    return found.filter((d, i, arr) => arr.findIndex((x) => x.path === d.path) === i);
}

const fileName = (p) => p.split("/").pop().replace(/\.md$/, "");

function docChip(doc) {
    return doc.exists
        ? `<a href="#" class="doc-chip doc-link" data-doc="${escapeHtml(doc.path)}" title="${escapeHtml(doc.path)}">📄 ${escapeHtml(fileName(doc.path))}</a>`
        : `<span class="doc-chip missing" title="未作成（短時間試作では省略の場合あり）">${escapeHtml(fileName(doc.path))}</span>`;
}

function renderHeader(s) {
    $("project-name").textContent = stripCode(s.info["プロジェクト名"]) || s.title;
    const mode = [stripCode(s.info["進め方"]), stripCode(s.info["確認方法"])].filter(Boolean).join(" ・ ");
    $("project-mode").textContent = mode || "HVE ワークフロー";

    const phases = s.phases.filter((p) => stripCode(p["状態"]) !== "対象外");
    const done = phases.filter((p) => /完了/.test(p["状態"])).length;
    const e = s.elapsed;
    const pct = e ? Math.min(100, Math.round((e.elapsed / e.limit) * 100)) : null;
    const over = e && e.elapsed > e.limit;

    $("stats").innerHTML = `
        <div class="stat">
            <span class="stat-label">現在の工程</span>
            <span class="stat-value">${escapeHtml(stripCode(s.status["現在の工程"]) || "—")}</span>
        </div>
        <div class="stat">
            <span class="stat-label">状態</span>
            <span class="stat-value">${chip(s.status["状態"])}</span>
        </div>
        <div class="stat">
            <span class="stat-label">工程の進み具合</span>
            <span class="stat-value">${done} / ${phases.length}</span>
            <div class="bar"><span style="width:${phases.length ? Math.round((done / phases.length) * 100) : 0}%"></span></div>
        </div>
        <div class="stat">
            <span class="stat-label">経過時間</span>
            <span class="stat-value ${over ? "over" : ""}">${e ? `${e.elapsed}分 / ${e.limit}分` : escapeHtml(stripCode(s.status["経過時間"]) || "—")}</span>
            ${pct !== null ? `<div class="bar ${over ? "over" : ""}"><span style="width:${pct}%"></span></div>` : ""}
        </div>
        <div class="stat">
            <span class="stat-label">最終更新</span>
            <span class="stat-value small">${escapeHtml(stripCode(s.info["最終更新日時"]) || "—")}</span>
        </div>`;
}

async function sendChoice(s, key, prompt) {
    state.sendStatus = "sending";
    renderHil(s);
    try {
        const res = await fetch("/api/send", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Dashboard-Token": state.config.sendToken },
            body: JSON.stringify({ choice: key, expectedPrompt: prompt }),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(result.error ?? `HTTP ${res.status}`);
        state.sendStatus = "sent";
        state.sentChoice = key;
        toast(`選択肢 ${key} を Copilot に送りました`);
    } catch (err) {
        state.sendStatus = "idle";
        toast(err.message);
    }
    renderHil(s);
}

function renderSendArea(key) {
    if (!state.config.canSend || !key) return "";
    if (state.sendStatus === "sent" && state.sentChoice === key) {
        return `<div class="send-row"><span class="sent-note">✓ 選択肢 ${escapeHtml(key)} を Copilot に送りました。チャットで進み具合を確認してください。</span></div>`;
    }
    if (state.sendStatus === "confirm") {
        return `<div class="send-row confirm" role="alertdialog" aria-label="送信の確認">
            <span>選択肢 <strong>${escapeHtml(key)}</strong> の内容を、今のチャットに送ります。よろしいですか？</span>
            <span class="send-actions">
                <button type="button" class="btn" id="send-cancel">やめる</button>
                <button type="button" class="btn primary" id="send-confirm">送信する</button>
            </span>
        </div>`;
    }
    const busy = state.sendStatus === "sending";
    return `<div class="send-row"><button type="button" class="btn primary" id="send-start" ${busy ? "disabled" : ""}>${busy ? "送信中…" : `選択肢 ${escapeHtml(key)} を Copilot に送る`}</button></div>`;
}

function renderHil(s) {
    if (!s.hilActive) { $("hil").innerHTML = ""; return; }
    const h = s.hil;
    const recommendedKey = recommendedChoiceKey(s);
    const keys = s.choices.map((c) => stripCode(c["選択肢"]));
    if (!keys.includes(state.selectedChoice)) state.selectedChoice = recommendedKey ?? null;
    const resumePrompt = stripCode(h["再開プロンプト"]).replace(/^「|」$/g, "");
    const prompt = (state.selectedChoice && promptForChoice(s, state.selectedChoice)) || resumePrompt;
    const locked = state.sendStatus === "sending";

    $("hil").innerHTML = `
        <section class="card hil">
            <div class="card-head">
                <h2>⏸ 入力待ち（HIL）</h2>
                <span class="muted">回答する人: ${escapeHtml(stripCode(h["回答する人"]) || "—")}</span>
            </div>
            <p class="hil-question">${cell(h["何を決めるか"])}</p>
            ${h["なぜ必要か"] ? `<p class="muted">${cell(h["なぜ必要か"])}</p>` : ""}
            <div class="choices" role="radiogroup" aria-label="選択肢">
                ${s.choices.map((c) => {
                    const key = stripCode(c["選択肢"]);
                    const recommended = key === recommendedKey;
                    const isSelected = key === state.selectedChoice;
                    return `<button type="button" role="radio" aria-checked="${isSelected}" ${locked ? "disabled" : ""} class="choice ${recommended ? "recommended" : ""} ${isSelected ? "selected" : ""}" data-choice="${escapeHtml(key)}">
                        <span class="choice-key"><span class="radio" aria-hidden="true"></span>${escapeHtml(key)}${recommended ? '<span class="badge">おすすめ</span>' : ""}</span>
                        <span class="choice-body">${cell(c["内容"])}</span>
                        <span class="choice-effect muted">→ ${cell(c["選ぶとどうなるか"])}</span>
                    </button>`;
                }).join("")}
            </div>
            ${prompt ? `<div class="prompt-label muted small">チャットに送るプロンプト${state.selectedChoice ? `（選択肢 ${escapeHtml(state.selectedChoice)}）` : ""}</div>
            <div class="prompt-row"><code id="resume-prompt">${escapeHtml(prompt)}</code><button type="button" class="btn" id="copy-prompt">コピー</button></div>` : ""}
            ${renderSendArea(state.selectedChoice)}
            ${!state.config.canSend ? `<p class="muted small send-hint">Copilot アプリのキャンバスとして開くと、ここから直接送れます。</p>` : ""}
        </section>`;

    $("hil").querySelectorAll(".choice").forEach((btn) => btn.addEventListener("click", () => {
        state.selectedChoice = btn.dataset.choice;
        if (state.sendStatus !== "sending") state.sendStatus = "idle";
        renderHil(s);
        $("hil").querySelector(`.choice[data-choice="${CSS.escape(state.selectedChoice)}"]`)?.focus();
    }));
    $("send-start")?.addEventListener("click", () => {
        state.sendStatus = "confirm";
        renderHil(s);
        $("send-confirm")?.focus();
    });
    $("send-cancel")?.addEventListener("click", () => {
        state.sendStatus = "idle";
        renderHil(s);
        $("send-start")?.focus();
    });
    $("send-confirm")?.addEventListener("click", () => sendChoice(s, state.selectedChoice, prompt));
    $("copy-prompt")?.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(prompt);
            toast("プロンプトをコピーしました。チャットに貼り付けて送ってください");
        } catch {
            const range = document.createRange();
            range.selectNodeContents($("resume-prompt"));
            getSelection().removeAllRanges();
            getSelection().addRange(range);
            toast("選択しました。Ctrl+C でコピーしてください");
        }
    });
}

function renderPhases(s) {
    const current = stripCode(s.status["現在の工程"]);
    const done = s.phases.filter((p) => /完了/.test(p["状態"])).length;
    $("phase-progress").textContent = `${done} / ${s.phases.length} 工程が完了・仮完了`;
    $("phases").innerHTML = s.phases.map((p) => {
        const name = stripCode(p["工程"]);
        const isCurrent = current && current.includes(name);
        const logs = s.workLog.filter((w) => stripCode(w["工程"]) === name);
        const docs = docsForPhase(name);
        const times = [stripCode(p["開始日時"]), stripCode(p["終了日時"])].filter(Boolean).map((t) => t.replace(/^\d{4}-/, "").replace(/:\d{2} [+-]\d{2}:\d{2}$/, ""));
        return `<li class="step ${stateClass(p["状態"])} ${isCurrent ? "current" : ""}">
            <span class="dot" aria-hidden="true"></span>
            <div class="step-body">
                <div class="step-head">
                    <strong>${escapeHtml(name)}</strong>
                    ${chip(p["状態"])}
                    ${isCurrent ? '<span class="badge">現在</span>' : ""}
                    <span class="muted step-time">${escapeHtml(times.join(" → "))}${p["所要時間"] ? ` ・ ${escapeHtml(stripCode(p["所要時間"]))}` : ""}</span>
                </div>
                <div class="step-meta muted">${cell(p["作るもの"])}${logs.length ? ` ・ 作業 ${logs.length}件` : ""}</div>
                ${docs.length ? `<div class="doc-chips">${docs.map(docChip).join("")}</div>` : ""}
                ${p["確認した人"] && stripCode(p["確認した人"]) ? `<div class="step-meta">確認: ${cell(p["確認した人"])} ${cell(p["確認日時"])}</div>` : ""}
            </div>
        </li>`;
    }).join("");
}

function renderNext(s) {
    const rows = s.next;
    $("next-card").hidden = !rows.length;
    $("next").innerHTML = rows.map((r) => `
        <div class="next-item">
            <span class="next-no">${escapeHtml(stripCode(r["順番"]))}</span>
            <div>
                <div><strong>${cell(r["すること"])}</strong></div>
                <div class="muted">${cell(r["始める条件"])} ・ 担当: ${cell(r["担当"])}</div>
                ${stripCode(r["プロンプト候補"]) ? `<div class="next-prompt">${cell(r["プロンプト候補"])}</div>` : ""}
            </div>
        </div>`).join("");
}

function renderWorkLog(s) {
    const counts = {
        all: s.workLog.length,
        open: s.workLog.filter((w) => !/終了/.test(w["状態"])).length,
        done: s.workLog.filter((w) => /終了/.test(w["状態"])).length,
    };
    const labels = { all: "すべて", open: "進行中", done: "終了" };
    $("log-filters").innerHTML = Object.entries(labels).map(([k, v]) =>
        `<button type="button" role="tab" class="filter ${state.logFilter === k ? "on" : ""}" data-filter="${k}" aria-selected="${state.logFilter === k}">${v} <span>${counts[k]}</span></button>`).join("");
    const rows = s.workLog.filter((w) => state.logFilter === "all" || (state.logFilter === "open") !== /終了/.test(w["状態"]));
    if (!rows.length) { $("worklog").innerHTML = `<p class="empty">該当する作業はありません。</p>`; return; }
    $("worklog").innerHTML = `<div class="table-wrap"><table class="log">
        <thead><tr><th>ID</th><th>作業</th><th>担当</th><th>状態</th><th>所要</th><th>作るもの</th></tr></thead>
        <tbody>${rows.map((w) => `<tr>
            <td class="nowrap">${escapeHtml(stripCode(w["ID"]))}<div class="muted small">${escapeHtml(stripCode(w["工程"]))}</div></td>
            <td>${cell(w["作業"])}${stripCode(w["最新の進捗"]) ? `<div class="muted small">${cell(w["最新の進捗"])}</div>` : ""}</td>
            <td class="nowrap">${escapeHtml(stripCode(w["担当"]))}</td>
            <td>${chip(w["状態"])}</td>
            <td class="nowrap">${escapeHtml(stripCode(w["所要時間"]) || "—")}</td>
            <td class="paths">${cell(w["作るもの"])}</td>
        </tr>`).join("")}</tbody></table></div>`;
}

function registerTable(rows, columns) {
    if (!rows.length) return `<p class="empty">なし</p>`;
    return `<div class="table-wrap"><table><thead><tr>${columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${columns.map((c) => `<td>${c === "状態" ? chip(r[c]) : cell(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function renderRegisters(s) {
    const unconfirmed = s.assumptions.filter((a) => /未確認/.test(a["状態"])).length;
    const unanswered = s.questions.filter((q) => /未回答/.test(q["状態"])).length;
    $("registers").innerHTML = `
        <details open>
            <summary>仮の前提 <span class="count">${s.assumptions.length}</span>${unconfirmed ? `<span class="chip wait">未確認 ${unconfirmed}</span>` : ""}</summary>
            ${registerTable(s.assumptions, ["ID", "仮の前提", "間違っていた場合の影響", "状態"])}
        </details>
        <details ${unanswered ? "open" : ""}>
            <summary>未解決の質問 <span class="count">${s.questions.length}</span>${unanswered ? `<span class="chip wait">未回答 ${unanswered}</span>` : ""}</summary>
            ${registerTable(s.questions, ["ID", "質問", "回答する人", "状態"])}
        </details>
        <details>
            <summary>省略した作業 <span class="count">${s.skipped.length}</span></summary>
            ${registerTable(s.skipped, ["省略したもの", "理由", "試作への影響", "後で行う条件"])}
        </details>`;
}

function relativeTime(ms) {
    const diff = (Date.now() - ms) / 1000;
    if (diff < 60) return "たった今";
    if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
    return `${Math.floor(diff / 86400)}日前`;
}

function renderDocs() {
    const q = $("doc-filter").value.trim().toLowerCase();
    const groups = {};
    for (const d of state.docs) {
        if (q && !d.path.toLowerCase().includes(q)) continue;
        const parts = d.path.split("/");
        const folder = parts.length > 2 ? parts[1] : "";
        (groups[folder] ??= []).push(d);
    }
    const order = ["", "project", "research", "requirements", "architecture", "delivery"];
    const keys = Object.keys(groups).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
    $("docs").innerHTML = keys.length ? keys.map((k) => `
        <div class="doc-group">
            <div class="doc-group-title">${escapeHtml(FOLDER_LABELS[k] ?? k)}</div>
            ${groups[k].map((d) => `<a href="#" class="doc-row doc-link ${state.current === d.path ? "selected" : ""}" data-doc="${escapeHtml(d.path)}">
                <span class="doc-name">${escapeHtml(d.path.replace(/^docs\//, ""))}</span>
                <span class="muted small">${relativeTime(d.mtime)}</span>
            </a>`).join("")}
        </div>`).join("") : `<p class="empty">文書が見つかりません。</p>`;
}

async function showDocument(path, { pushHistory = true, anchor } = {}) {
    try {
        const md = await fetchText(`/api/file?path=${encodeURIComponent(path)}`);
        if (pushHistory && state.current && state.current !== path) state.history.push(state.current);
        state.current = path;
        $("viewer-path").textContent = path;
        $("viewer-back").disabled = !state.history.length;
        const body = $("viewer-body");
        body.innerHTML = renderMarkdown(md, { basePath: path });
        const heads = [...body.querySelectorAll("h2, h3")];
        $("viewer-toc").innerHTML = heads.map((h) => `<a href="#" class="anchor-link lvl-${h.tagName.toLowerCase()}" data-anchor="${escapeHtml(h.id)}">${escapeHtml(h.textContent)}</a>`).join("");
        $("viewer-toc").hidden = heads.length < 3;
        if (anchor) scrollToAnchor(anchor);
        else body.parentElement.scrollTop = 0;
        renderDocs();
    } catch (err) {
        toast(`表示できません: ${err.message}`);
    }
}

function scrollToAnchor(anchor) {
    const target = document.getElementById(decodeURIComponent(anchor));
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadAll() {
    const [docs, statusMd] = await Promise.all([
        fetch("/api/docs", { cache: "no-store" }).then((r) => r.json()),
        fetchText(`/api/file?path=${encodeURIComponent(state.config.statusPath)}`).catch(() => null),
    ]);
    state.docs = docs;
    if (statusMd === null) {
        $("project-name").textContent = "進捗表が見つかりません";
        $("project-mode").textContent = state.config.statusPath;
        renderDocs();
        return;
    }
    const s = summarizeStatus(statusMd);
    state.summary = s;
    renderHeader(s);
    renderHil(s);
    renderPhases(s);
    renderNext(s);
    renderWorkLog(s);
    renderRegisters(s);
    renderDocs();
}

function connectEvents() {
    const es = new EventSource("/events");
    es.onopen = () => $("live").classList.remove("off");
    es.onerror = () => $("live").classList.add("off");
    es.addEventListener("changed", async (ev) => {
        const { file } = JSON.parse(ev.data);
        await loadAll();
        if (state.current && (!file || state.current.endsWith(file))) await showDocument(state.current, { pushHistory: false });
    });
    es.addEventListener("show", (ev) => showDocument(JSON.parse(ev.data).path));
}

document.addEventListener("click", (ev) => {
    const docLink = ev.target.closest(".doc-link");
    if (docLink) {
        ev.preventDefault();
        showDocument(docLink.dataset.doc, { anchor: docLink.dataset.anchor });
        return;
    }
    const anchorLink = ev.target.closest(".anchor-link");
    if (anchorLink) {
        ev.preventDefault();
        scrollToAnchor(anchorLink.dataset.anchor);
        return;
    }
    const filter = ev.target.closest(".filter");
    if (filter) {
        state.logFilter = filter.dataset.filter;
        if (state.summary) renderWorkLog(state.summary);
    }
});

$("reload").addEventListener("click", async () => {
    await loadAll();
    if (state.current) await showDocument(state.current, { pushHistory: false });
    toast("最新の内容を読み込みました");
});
$("viewer-back").addEventListener("click", () => {
    const prev = state.history.pop();
    if (prev) showDocument(prev, { pushHistory: false });
});
$("viewer-status").addEventListener("click", () => showDocument(state.config.statusPath));
$("doc-filter").addEventListener("input", renderDocs);

(async () => {
    state.config = await fetch("/api/config", { cache: "no-store" }).then((r) => r.json());
    await loadAll();
    const initial = state.config.initialDocument
        ?? (state.docs.some((d) => d.path === "docs/project/traceability-matrix.md") ? "docs/project/traceability-matrix.md" : state.config.statusPath);
    await showDocument(initial, { pushHistory: false });
    connectEvents();
})();
