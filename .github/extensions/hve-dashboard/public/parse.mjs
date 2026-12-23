// Shared by the extension process (Node) and the canvas page (browser).

export function stripCode(text) {
    return String(text ?? "").replace(/`/g, "").trim();
}

export function splitSections(markdown) {
    const sections = [];
    let current = { level: 0, title: "", lines: [] };
    let inFence = false;
    for (const line of String(markdown).split(/\r?\n/)) {
        if (/^\s*```/.test(line)) inFence = !inFence;
        const m = !inFence && /^(#{1,6})\s+(.*)$/.exec(line);
        if (m) {
            sections.push(current);
            current = { level: m[1].length, title: m[2].trim(), lines: [] };
        } else {
            current.lines.push(line);
        }
    }
    sections.push(current);
    return sections.map((s) => ({ level: s.level, title: s.title, body: s.lines.join("\n") }));
}

export function splitRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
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

export function isSeparatorRow(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
}

export function parseTables(body) {
    const lines = String(body).split(/\r?\n/);
    const tables = [];
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().startsWith("|") && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
            const headers = splitRow(lines[i]);
            const rows = [];
            let j = i + 2;
            while (j < lines.length && lines[j].trim().startsWith("|")) {
                const cells = splitRow(lines[j]);
                const row = {};
                headers.forEach((h, k) => { row[h] = cells[k] ?? ""; });
                rows.push(row);
                j++;
            }
            tables.push({ headers, rows });
            i = j - 1;
        }
    }
    return tables;
}

function findSection(sections, title) {
    return sections.find((s) => s.title === title) ?? sections.find((s) => s.title.startsWith(title));
}

function firstTable(sections, title) {
    const s = findSection(sections, title);
    return s ? parseTables(s.body)[0] ?? null : null;
}

function keyValues(table) {
    const out = {};
    if (!table) return out;
    const [k, v] = table.headers;
    for (const row of table.rows) out[stripCode(row[k])] = row[v] ?? "";
    return out;
}

// Template rows such as `[作業の内容]` / `YYYY-MM-DD` are placeholders, not progress.
function isPlaceholderRow(row) {
    const text = Object.values(row).join(" ");
    return /`\[[^\]]+\]`|YYYY-MM-DD/.test(text) && !/\d{4}-\d{2}-\d{2} \d/.test(text);
}

export function parseElapsed(text) {
    const m = /経過\s*(\d+)\s*分\s*\/\s*制限\s*(\d+)\s*分/.exec(String(text ?? ""));
    return m ? { elapsed: Number(m[1]), limit: Number(m[2]) } : null;
}

export function summarizeStatus(markdown) {
    const sections = splitSections(markdown);
    const info = keyValues(firstTable(sections, "プロジェクト情報"));
    const status = keyValues(firstTable(sections, "現在の状況"));
    const hil = keyValues(firstTable(sections, "入力待ち（HIL）"));
    const rowsOf = (title) => (firstTable(sections, title)?.rows ?? []).filter((r) => !isPlaceholderRow(r));
    const choicesSection = sections.find((s) => s.level >= 3 && s.title === "選択肢");
    return {
        title: sections.find((s) => s.level === 1)?.title ?? "プロジェクト進捗",
        info,
        status,
        elapsed: parseElapsed(status["経過時間"]),
        phases: firstTable(sections, "工程一覧")?.rows ?? [],
        workLog: rowsOf("作業ログ"),
        hil,
        hilActive: Boolean(hil["状態"]) && stripCode(hil["状態"]) !== "入力待ちなし",
        choices: choicesSection ? (parseTables(choicesSection.body)[0]?.rows ?? []).filter((r) => !isPlaceholderRow(r)) : [],
        questions: rowsOf("未解決の質問"),
        assumptions: rowsOf("仮の前提"),
        skipped: rowsOf("省略した作業"),
        next: rowsOf("次にすること"),
    };
}

export function recommendedChoiceKey(summary) {
    const recommendation = stripCode(summary.hil["おすすめ"]);
    return summary.choices.map((c) => stripCode(c["選択肢"])).find((k) => k && recommendation.startsWith(k)) ?? null;
}

/** Builds the chat prompt for a HIL choice. The recommended choice uses the ledger's resume prompt. */
export function promptForChoice(summary, key) {
    if (!summary.hilActive) return null;
    const choice = summary.choices.find((c) => stripCode(c["選択肢"]) === key);
    if (!choice) return null;
    const resumePrompt = stripCode(summary.hil["再開プロンプト"]).replace(/^「|」$/g, "");
    if (key === recommendedChoiceKey(summary) && resumePrompt) return resumePrompt;
    return `${key} で進めて。${stripCode(choice["内容"])}`;
}

export function compactSummary(summary) {
    const open = summary.workLog.filter((r) => !/終了/.test(r["状態"] ?? ""));
    return {
        project: stripCode(summary.info["プロジェクト名"]),
        mode: stripCode(summary.info["進め方"]),
        currentPhase: stripCode(summary.status["現在の工程"]),
        state: stripCode(summary.status["状態"]),
        elapsed: summary.elapsed,
        lastUpdated: stripCode(summary.info["最終更新日時"]),
        phases: summary.phases.map((p) => ({ phase: stripCode(p["工程"]), state: stripCode(p["状態"]), duration: stripCode(p["所要時間"]) })),
        hil: summary.hilActive
            ? {
                what: stripCode(summary.hil["何を決めるか"]),
                recommendation: stripCode(summary.hil["おすすめ"]),
                choices: summary.choices.map((c) => `${stripCode(c["選択肢"])}: ${stripCode(c["内容"])}`),
            }
            : null,
        openWork: open.map((r) => `${stripCode(r["ID"])} ${stripCode(r["作業"])}（${stripCode(r["状態"])}）`),
        unconfirmedAssumptions: summary.assumptions.filter((a) => /未確認/.test(a["状態"] ?? "")).length,
    };
}
