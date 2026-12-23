# Project Guidelines

These rules apply to every chat in this repository. This file states each rule once; the owner below holds the details, exceptions, and commands. Read the owner before acting on a rule.

| Procedure | Owner |
| --- | --- |
| Process order and rules, workflow modes, cloud deployment lane, risky operations, HIL, execution-time recording, status-file updates | `.github/skills/artifact-workflow/SKILL.md` |
| Project kickoff | `.github/skills/hve-kickoff/SKILL.md` |
| Project documents | `.github/instructions/documentation.instructions.md` |
| `src/README.md` content | `.github/instructions/source-code.instructions.md` |
| `infra/` and deployment configuration | `.github/instructions/infrastructure.instructions.md` |
| Review verdicts | `.github/skills/deliverable-quality-gate/SKILL.md` |

## Workflow

- Read `docs/project-status.md` before creating or changing project artifacts. It is the only ledger for phase status and approval.
- Use `通常` unless `docs/project-status.md` selects `短時間試作`.
- Run every process in order through its owner agent, in both modes. Time pressure shortens outputs; it never skips or reorders a process or moves a specialist's output to the `Hyper Velocity Engineering Lead`.
- Write each document, its traceability rows, and its status updates as the work happens, not at the end. A specialist updates only its own `作業ログ` row; the Lead updates the rest of `docs/project-status.md`.
- In `通常`, a process is complete only after its completion guide is met and a person's confirmation is recorded.
- Reuse approved upstream artifacts. Do not silently replace approved decisions.
- Do not inspect or change a cloud environment before the architecture process closes: no `az` or `azd` commands, no cloud MCP tools, and no cloud deployment skills.
- Risky operations are production release, real confidential or personal data, regulated or safety-critical behavior, destructive operations, credentials, paid-resource creation, and irreversible decisions. In `通常`, always stop for a person before them. In `短時間試作`, do not perform them and do not stop: take the safe alternative, record what was skipped, and list it in 最終確認. The only exceptions are the operations that `.github/skills/artifact-workflow/references/cloud-lane.md` allows after a kickoff request names the deployment target.
- Only the `Hyper Velocity Engineering Lead` asks the user, in the main chat. Before any question or `確認待ち`, including 最終確認, it fills in the `入力待ち（HIL）` section and its choices in `docs/project-status.md`. In `通常`, a timeout is not an answer. For `短時間試作`, follow `artifact-workflow` > `Wait for Human Input (HIL)`.

## Agent Tools

- Each custom agent's `tools` field is the single source of truth for that role's capabilities. Keep it at least privilege.
- When a procedure needs `execute`, call the available terminal tool.

## Evidence

- Separate verified facts, inferences, assumptions, and recommendations. Record missing information as an open question or explicit assumption.
- Prefer primary and current sources. For material external claims, record the URL, publication or update date when available, access date, and confidence.
- Never fabricate facts, citations, metrics, customer examples, benchmarks, test results, or approvals.

## Traceability

- Use stable IDs: `INSIGHT-NNN`, `KPI-NNN`, `REQ-NNN`, `ADR-NNN`, `TASK-NNN`, and `TEST-NNN`. IDs are permanent: never renumber or reuse one.
- Link requirements to insights or KPIs, decisions to requirements, tasks to requirements, and tests to tasks and requirements.
- Update `docs/project/traceability-matrix.md` when adding or changing a tracked item.

## Implementation

- Change `src/` and `tests/` only for an approved implementation task. In `短時間試作`, a task inside the kickoff-confirmed primary flow is approved when it has linked `REQ`, `TASK`, and `TEST` IDs and an explicit validation command.
- Change `infra/` and deployment configuration only through the `Cloud Engineer`.
- Follow the selected architecture and existing patterns. Keep changes within the task and add no credentials or production data.
- Add or update tests for every behavioral change, run the task's validation, and record the actual commands, results, and remaining risks in the task.

## Documentation

- Record the start, end, and elapsed time of every project-output creation, update, or review from actual clock calls before the first edit and after validation. Always make the call and never estimate. The command and failure handling are in `artifact-workflow` > `Record Execution Time`.
- Write user-facing text in plain Japanese with short sentences, and explain unavoidable abbreviations at first use.
- End user-facing progress reports with the recommended next action, required input, what starts next, and one to three prompt candidates.
