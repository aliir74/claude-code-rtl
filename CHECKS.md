# Repository checks

Use Node 26. Run `bash .github/check.sh` from the repository root. The same command runs on pull requests and pushes to main.

Check formatting, lint and static types. Require 100% type coverage. Run the real FriBidi harness with 100% line, function and branch thresholds. The Claude plugin runtime tests require the Claude CLI.
