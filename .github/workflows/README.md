# GitHub Actions

`ci.yml` runs checks, tests, and Electron end-to-end builds on pushes to
`main` and pull requests. The Windows and macOS matrix consumes GitHub Actions
minutes and has not been verified on this repository yet.

Inherited automation is retained in `../workflows-disabled/` and does not run
from that directory. It includes AI review, issue and PR management, runner
maintenance, and release workflows. Review each workflow's permissions,
account names, secrets, environments, runners, and external services before
moving it back here. In particular, the inherited release workflow requires
signing and publishing configuration specific to the original project.
