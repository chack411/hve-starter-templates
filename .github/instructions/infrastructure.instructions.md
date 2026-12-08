---
name: Infrastructure Code
description: "Use when creating or changing infrastructure as code, deployment configuration, or deployment packaging for the cloud deployment lane."
applyTo: "infra/**,azure.yaml"
---

# Infrastructure Code Rules

- Write the resource list in `docs/delivery/deployment-plan.md` before writing code for it. Change these files only in the `Cloud Engineer` lane, after 設計 is `仮完了` or `完了`, and only for resources in that list.
- Implement the hosting choice in the ADR. A different service, SKU tier, or region is an architecture change that goes back to the Lead.
- Parameterize the environment name and region. Tag every resource with the project and environment names.
- Keep secrets out of code and parameter files. Prefer managed identity. Otherwise, use a secret store or a value supplied at deploy time.
- Use the lowest-cost or free SKU that meets the ADR, and avoid optional resources the primary flow does not need.
- Validate before any deployment with a build and a preview or what-if. Record the commands and actual results in `deployment-plan.md`.
- Never add commands that change or delete resources outside the project's dedicated resource group, or that delete resources inside it. Updates and redeploys of the planned resources are allowed.
- The one exception outside the group is a role assignment on an existing resource that the kickoff named, within `artifact-workflow` > `Cloud Deployment Lane`: scope it to that resource only, assign the least-privileged data-plane role to a managed identity from the dedicated group, reference the existing resource read-only (for example Bicep `existing`), and never modify that resource or its other role assignments.
