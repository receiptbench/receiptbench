# Maintaining ReceiptBench

## Listing management (promote, hide, unhide, delete)

Use the GitHub Actions workflow `Manage listings` (Actions tab, Run workflow). It is `workflow_dispatch` only.

- Inputs: action, run_id (uuid4, or test-* on results-test), dataset (results-test by default, or results), reason (max 200 characters), confirm (for delete on results, type the run_id again).
- Only `beastllama` can run it (`if: github.actor == 'beastllama'`).
- The job uses the `hf-bot` environment, which must have Robert as a required reviewer and allow deployments from `main` only. `HF_TOKEN` lives in that environment, not in repo secrets.
- Every action appends a line to `audit.jsonl` in the dataset (action, run_id, dataset, actor, reason, UTC time, before, after). The job summary shows it.
- Hidden rows stay in `runs.jsonl` but the site does not show them.
- Promote sets cert_level to `valid` (Harness-valid), which ranks the run.

Local equivalent: `receiptbench admin manage <action> --run-id ... --dataset results-test --reason ... --actor beastllama`.

## Scheduled bot and inactivity

GitHub disables scheduled workflows in public repositories after 60 days without repository activity. If the submission bot stops running, re-enable it on the Actions tab. Any push to the default branch resets the timer. No keepalive workflow is added, to avoid automated commits.

## Releasing the CLI to PyPI

`.github/workflows/release.yml` runs only when a tag `cli-v*` is pushed. The build job fails if the tag version does not match `cli/pyproject.toml`. The publish job uses PyPI trusted publishing (OIDC), with no API token.

Before any `cli-v*` tag is pushed, the `pypi` GitHub environment must exist with Robert as a required reviewer, and PyPI must have a trusted publisher for this repository, workflow `release.yml`, environment `pypi`. Pushing `cli-v0.1.0` starts a publish that waits for Robert's approval. Note the name `receiptbench` on PyPI already exists as a 0.0.1 placeholder.

## Actions allowed by the organization

The org allows only GitHub-created actions. Non-`actions/*` actions used:

- `pypa/gh-action-pypi-publish@7245906fb61fa33a13554f9d5fb856fe61758086` (v1.14.3) in release.yml
