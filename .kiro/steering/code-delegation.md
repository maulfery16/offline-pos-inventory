---
inclusion: always
---

# Code Delegation Rule

## Mandatory: Delegate ALL code changes to workflow agents

**NEVER write or edit code directly in the orchestrator session.** No `fs_write`, `str_replace`, `fs_append`, or Python/shell patch scripts. No exceptions.

When any task requires creating, modifying, or deleting source files:

1. Delegate immediately via `run_workflow` with a `workflowPrompt` brief.
2. The brief must include: exact file paths, what to change and why, constraints, and how to verify.
3. Use `agent://wf-coder` for single-file or small scoped changes.
4. Use a full `workflowPrompt` (implement + review loop) for multi-file or complex changes.

## Why

Direct orchestrator edits — including Python scripts, `mjs` patch files, or inline `str_replace` chains — are slow, error-prone, and hard to review. Workflow agents read the actual file state, apply edits with full context, and verify correctness before reporting back.

## Fast path (single agent, small change)

```
run_workflow(
  workflowPath: "agent://wf-coder",
  inputs: {
    prompt: "<self-contained task: file paths, what to change, constraints, verification>"
  }
)
```

## Standard path (multi-file or needs review)

```
run_workflow(
  workflowPrompt: "<full task brief with file paths, decisions, constraints, verification steps>"
)
```

## What stays with the orchestrator

- Clarifying requirements with the user
- Reading steering files and AGENTS.md
- Launching and monitoring workflows
- One-line config edits in steering/config files (not application source)
