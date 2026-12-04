# Claude Code Configuration

This directory contains Claude Code configuration for the چاره project.

## Skills

Skills are invoked with `/chareh:<skill>`. Available skills:

| Skill                                | Description                                              | Uses                                            |
| ------------------------------------ | -------------------------------------------------------- | ----------------------------------------------- |
| `/chareh:plan-to-issue`              | Convert a plan to a GitHub issue                         | -                                               |
| `/chareh:fix-issue`                  | Fix a GitHub issue                                       | `pr-push`                                       |
| `/chareh:pr-fix`                     | Fix PR issues from CI failures or review comments        | `pr-fix:comments`, `pr-fix:ci`                  |
| `/chareh:pr-fix:comments`            | Address unresolved PR review comments                    | `pr-push`                                       |
| `/chareh:pr-fix:ci`                  | Fix latest-run E2E and cross-platform unit test failures | `deflake-e2e-from-run`, `e2e-rebase`, `pr-push` |
| `/chareh:pr-rebase`                  | Rebase the current branch                                | `pr-push`                                       |
| `/chareh:pr-push`                    | Push changes and create/update a PR                      | `remember-learnings`                            |
| `/chareh:e2e-rebase`                 | Rebase E2E test snapshots                                | -                                               |
| `/chareh:deflake-e2e`                | Deflake flaky E2E tests                                  | -                                               |
| `/chareh:deflake-e2e-recent-commits` | Gather flaky tests from recent CI runs and deflake them  | `deflake-e2e`, `pr-push`                        |
| `/chareh:session-debug`              | Debug session issues                                     | -                                               |
| `/chareh:pr-screencast`              | Record visual demo of PR feature                         | -                                               |
| `/chareh:feedback-to-issues`         | Turn customer feedback into GitHub issues                | -                                               |
| `/chareh:promote-beta-to-stable`     | Promote latest pre-release to stable release             | -                                               |
| `/remember-learnings`                | Capture session learnings into AGENTS.md/rules           | -                                               |
