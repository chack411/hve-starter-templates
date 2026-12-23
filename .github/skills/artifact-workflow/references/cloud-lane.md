# Cloud Deployment Lane

This file is the single definition of the lane that runs when the kickoff records a `デプロイ先`. It applies in both modes. The ban on cloud work before 設計 closes, and every other section named here, such as `Process Rules`, are in [SKILL.md](../SKILL.md). Output paths follow its `Processes` table.

## Lane steps

The lane has one `工程一覧` row, クラウド構成, with two `作業ログ` rows: 準備 and デプロイ. The row becomes `作業中` when 準備 starts and closes only after デプロイ, so it stays open while 実装準備 and 実装 move on. Each step waits only for the processes named in it.

1. **設計** (`Solution Architect`): choose the hosting service in the ADR from documentation only. Record the runtime contract the app must meet, such as listening port, configuration through environment variables, health-check path, and build output. The Delivery Planner puts the contract into the `TASK`, so the Implementation Engineer builds it in from the start.
2. **準備** (`Cloud Engineer`): start once 設計 is `仮完了` or `完了`, in parallel with 実装準備 and 実装. Create no resource in this step:
   - Write the resource list from the ADR into `delivery/deployment-plan.md` first, so the IaC has an approved list to follow.
   - Write the IaC for those resources.
   - Run read-only preflight checks: signed-in account, subscription, region, SKU availability, and quota.
   - Validate the IaC with a build and a preview or what-if.
   - Add the results and the cost estimate to `deployment-plan.md`.

   The Cloud Engineer does not edit `src/` or `tests/`. A runtime-contract gap goes to the Lead, who routes it to the `TASK` owner.
3. **デプロイ** (`Cloud Engineer`): start when 実装 is `仮完了` or `完了` with passing validation and the 準備 row is `終了`. Apply the approval rule below, then provision, deploy, run the smoke check, and record the endpoint and the cleanup command. Then close クラウド構成 as `Process Rules` rule 6 describes.
4. **最終確認** starts only when both 実装 and クラウド構成 are `仮完了` or `完了`, and includes the deployment evidence.

The smoke check uses one `TEST` ID that the Lead reserves for the Cloud Engineer. It links to the implementation `TASK` and its `REQ` IDs, because it verifies the same primary flow in the deployed environment. The Delivery Planner lists it in the `TASK` as run by the Cloud Engineer.

## Approval for creating resources

- `通常`: one `入力待ち（HIL）` right before provisioning. Show the resource list, region, SKUs, cost estimate, preview result, any role assignments on existing resources, and the cleanup and revoke commands.
- `短時間試作`: a kickoff request that names the `デプロイ先` is the user's approval to create the planned prototype resources, so there is no additional HIL. These guardrails apply:
  - Use one new, dedicated resource group or equivalent for this project and environment, tagged with the project name.
  - Deploy a non-production environment only: no real confidential or personal data and no custom domain or production traffic.
  - Use the lowest-cost or free SKUs that satisfy the ADR, and only the resources in `deployment-plan.md`.
  - Use the current signed-in CLI account and its default subscription. Record the subscription name, not credentials.
  - Inside the dedicated group, create and update the planned resources freely, including redeploys and retries. Never modify or delete anything outside the group, except the role assignment below, and never run cleanup automatically.
  - Existing-resource role assignment: when the kickoff request names an existing resource that the app uses, for example an existing Foundry resource, and `deployment-plan.md` lists the assignment, add a role assignment on that resource. All of these must hold:
    - The assignee is a managed identity created in the dedicated group.
    - The scope is that resource only, not its resource group or subscription.
    - The role is the least-privileged data-plane role the ADR needs, for example `Azure AI User` or `Cognitive Services OpenAI User`. Never Owner, Contributor, User Access Administrator, Role Based Access Control Administrator, or any role that can change the resource or grant access.
    - Only add. Never change or remove existing role assignments, and never change the resource's settings.
    - Record the revoke command in `deployment-plan.md`, because cleanup of the dedicated group does not remove this assignment.

## Stop conditions

When any condition below holds, the `Cloud Engineer` does not ask the user.

- `通常`: stop and return an `入力が必要` request to the Lead, as `Wait for Human Input (HIL)` describes.
- `短時間試作`: do not stop. Skip that operation, finish what the guardrails allow, record the skipped operation with the reason and the command to run it later in `deployment-plan.md`, and report it to the Lead for 最終確認.

Conditions:

- Sign-in or credential input is needed.
- A preflight check shows the plan cannot work.
- The deployment needs a resource, SKU, or region outside the plan, or a change to the architecture.
- An operation would change or delete a resource that existed before this lane, other than the existing-resource role assignment above, or delete a resource in the dedicated group.
- A role assignment falls outside the existing-resource rule above, or the signed-in account lacks permission to create it.
- The work leads toward a production release.
