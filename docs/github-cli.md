# GitHub CLI (`gh`) — Repo Workflow Notes

Updated 2026-08-06. The previous version of this doc was written for a macOS
(Homebrew) machine and a PR-to-`dev` workflow; neither matches this repo any
more, so it was cut down to what is true today.

- Dev machine is Windows 11; `gh` is expected on `PATH` (no Homebrew paths).
- **PRs target `main`** (the repo default branch).

```bash
gh --version
gh auth status
gh pr create --base main --head <branch-name> --title "<title>" --body "<body>"
```
