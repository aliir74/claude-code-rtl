# Repository checks

Run `bash .github/check.sh` from the repository root. CI runs the same command on pull requests and
pushes to `main`. It needs Node 26 and `fribidi` on `PATH` (`brew install fribidi`, or
`apt install libfribidi-bin`). `npm ci` installs the rest, including the Claude CLI. No login is used.

| Check                             | Scope                               | Required                                                      |
| --------------------------------- | ----------------------------------- | ------------------------------------------------------------- |
| Prettier                          | TypeScript                          | no changes                                                    |
| oxlint, type-aware                | all TypeScript                      | no findings; `any`, `!` and unsafe type assertions are banned |
| Suppression comments              | all TypeScript but `.claude/types/` | none, for lint, types, formatting or coverage                 |
| `tsc`                             | `hooks/`, `tests/`, `harness/`      | no errors                                                     |
| `type-coverage --strict`          | the same                            | 100%                                                          |
| Vitest                            | `hooks/**`, imported or not         | 100% statements, branches, functions and lines                |
| `harness/*.check.ts`              | the real FriBidi binary             | all pass, and a missing binary fails                          |
| `claude plugin test`              | the real plugin host                | all pass                                                      |
| `claude plugin validate --strict` | a copy of the shipped plugin        | no errors or warnings                                         |

`claude plugin test` cannot report coverage. Vitest therefore runs the same `tests/` files through
`harness/testing-shim.ts`, and `harness/register.vitest.ts` drives `register.ts` with a fake engine.
`tests/hook-assistant.test.ts` needs the real host, so only `claude plugin test` runs it.

`.claude/types/` is excluded from formatting, lint and type coverage because Claude Code generates it.
It was written by 2.1.273 and the pinned CLI is newer, so `claude plugin validate .` prints type
warnings about `tests/`. They do not fail the check. Regenerating the types clears them.
