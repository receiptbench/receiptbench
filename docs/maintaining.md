# Maintaining ReceiptBench

## GitHub environments

| Environment | Used by | Secret | Protection |
| --- | --- | --- | --- |
| `hf-bot` | `submissions.yml` (cron bot, runs unattended) | `HF_TOKEN`: the bot account's write token for the results datasets | No required reviewer, because the bot must run on a schedule. Deployment branches: `main` only. |
| `listings` | `manage-listings.yml` (manual) | `HF_TOKEN`: an environment secret holding a separate, listings-scoped Hugging Face token (not the bot's) | Required reviewer: Robert. Deployment branches: `main` only. |
| `pypi` | `release.yml` (publish job) | none (PyPI trusted publishing, OIDC) | Required reviewer: beastllama. Deployment tags: `cli-v*` only (no branches). |

Every job that can see a Hugging Face token is behind an environment, so a pull request branch can never read it.

## Listing management (promote, hide, unhide, delete)

Use the GitHub Actions workflow `Manage listings` (Actions tab, Run workflow). It is `workflow_dispatch` only and always runs from `main`.

- Inputs: action, run_id (uuid4, or test-* on results-test), dataset (results-test by default, or results), reason (max 200 characters), confirm (for delete on results, type the run_id again).
- Only `beastllama` can run it (`if: github.actor == 'beastllama'`). Inputs reach the shell only as environment variables and are validated before use.
- The job uses the `listings` environment, so Robert approves every run. It reads the environment secret `HF_TOKEN` and fails with a clear error if it is missing.
- **Beast sets this up:** create a Hugging Face token for the listing job (write access to the two results datasets only, nothing else), store it as the environment secret `HF_TOKEN` in the `listings` environment (an environment secret overrides a repository secret of the same name), add Robert as required reviewer and restrict deployments to `main`. The bot's own `HF_TOKEN` lives only in the `hf-bot` environment and must not also exist as a repository-level secret: GitHub falls back to a repository secret with the same name when the environment has none, and the job cannot tell the two apart.
- Every action appends a line to `audit.jsonl` in the dataset (action, run_id, dataset, actor, reason, UTC time, before, after). The job summary shows it.
- Hidden rows stay in `runs.jsonl` but the site does not show them.
- The submission bot publishes passing runs directly as `valid` (Harness-valid). The manual promote action remains available for legacy `submitted` rows. Review their evidence against the current validator before promoting.

Local equivalent: `receiptbench admin manage <action> --run-id ... --dataset results-test --reason ... --actor beastllama`.

## Scheduled bot and inactivity

The bot is scheduled at minutes 20 and 50 of each UTC hour to avoid the top-of-hour load. Each run summarizes the queue and warns when a submission is still open after an hour. Review the `Check submissions` history if new jobs stop appearing. Use **Run workflow** for immediate processing, or **dry run** to inspect decisions without writing. GitHub can delay or drop scheduled runs and disables public schedules after 60 days without repository activity. Re-enable the workflow on the Actions tab if needed.

## Releasing the CLI to PyPI

`.github/workflows/release.yml` runs only when a tag `cli-v*` is pushed. The build job fails if the tag version does not match `cli/pyproject.toml`. The publish job uses PyPI trusted publishing (OIDC), with no API token.

Before any `cli-v*` tag is pushed, the `pypi` GitHub environment must exist with beastllama as a required reviewer (it allows `cli-v*` tags only, not the `main` branch), and PyPI must have a trusted publisher for this repository, workflow `release.yml`, environment `pypi`. The publish job waits for the required reviewer after the wheel smoke tests pass.

Keep the package version in `cli/pyproject.toml` and `cli/receiptbench/__init__.py` aligned. The Hub install fallback uses that package’s own release tag. Update the CLI README before building because PyPI displays it.

Verify the new wheel from PyPI and test the version-pinned `uvx` command with an empty cache before changing public commands. Then update `lib/site.ts`, `AGENTS.md`, the top-level README and the copyable examples in both `docs/receiptbench-prototype*.html` files together. Add the release to the changelog. Check the generated local and submission commands, both agent prompts and the published `/agents.md`. Keep historical release notes and receipt versions intact. The site’s private package version, benchmark spec, harness version, bundle format and ReceiptIndex formulas have separate version histories.

### Two-PR release procedure (used for CLI `0.4.0` / `bundle/2`)

`.github/workflows/ci.yml` installs `receiptbench[hub]==${CLI_VERSION}` **from PyPI** in the `site` job, while the `cli` job installs `./cli[hub]` locally. Because a new CLI version is not on PyPI until its tag is pushed on `main`, releases that change CLI commands or versions always ship in two PRs:

1. **PR A (CLI + backend readiness):** Bump `cli/pyproject.toml` and `cli/receiptbench/__init__.py` (for example to `0.4.0`), keep `lib/site.ts` `CLI_VERSION` on the currently published PyPI wheel (`0.3.2`), keep `AGENTS.md` and root `README.md` `receiptbench[hub]==` pins on `0.3.2`, and keep all commands tested by `cli/tests/smoke_site_commands.py` valid against both versions. Do not add new dependencies to `cli/pyproject.toml` without also updating hash-locked `cli/requirements-bot.txt` (used with `--no-deps` in `submissions.yml`).
2. **Tag and publish:** After PR A merges to `main`, push the matching tag (`git tag cli-v0.4.0 && git push origin cli-v0.4.0`), approve the `pypi` environment once the wheel smoke check passes, and confirm the wheel installs cleanly from PyPI.
3. **PR B (promote site pin):** Bump `CLI_VERSION` in `lib/site.ts` along with `AGENTS.md`, root `README.md`, and any site copy-paste examples, then verify `npm run check` and `node tests/e2e-hostile.mjs`.

### Validating `receiptbench-bundle/2`

`cli/receiptbench/validate.py` and `hfbot.py` accept both `receiptbench-bundle/1` and `receiptbench-bundle/2`. See [`docs/bundle-v2-schema.md`](bundle-v2-schema.md) for the exact archive layout, bounds, recomputation rules, anti-spoofing checks, and the `v0.8` `100/100` cutover gate.

## Actions allowed by the organization

The org allows only GitHub-created actions. Non-`actions/*` actions used:

- `pypa/gh-action-pypi-publish@7245906fb61fa33a13554f9d5fb856fe61758086` (v1.14.3) in release.yml

`cli/tests/test_workflows.py` fails if another one is added, if any `uses:` is not pinned to a full commit SHA, or if an input is interpolated into a shell script.

## Signing keys

`registry/keys.json` pins a Hugging Face username to its signing key ids. Users not listed are trust on first use (the bot records the first key it accepts). To pin a maintainer, add `"<hf-username>": ["ed25519:<key id>"]` in a reviewed pull request. The key id is printed by `receiptbench keygen`.

**Robert's key is not pinned yet.** No signing key for `beastllama` or `randomllama` exists in this repository or on the results datasets (checked registry/keys.json and the runs.jsonl of receiptbench/results and receiptbench/results-test), so none was added. To pin it:

1. Robert creates his key once, on his own machine: `receiptbench keygen --key ~/.receiptbench/signing.key`. It prints his key id (`ed25519:...`). Keep the key file private and back it up.
2. Add it to registry/keys.json under users, for example `{"users": {"beastllama": ["ed25519:<his key id>"]}}`, in a reviewed pull request. Use the Hugging Face username he submits with.
3. Until then he is trust on first use: the first key the bot accepts for him is recorded in keys.json on the dataset.

