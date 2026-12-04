# App operations

`src/ipc/handlers/app_handlers.ts` owns IPC registration. It retains the typed,
trusted-raw and logged-legacy transports, startup hooks, test-only gates and
registration order. Existing callers still use `registerAppHandlers()`.

Request implementations live under `src/ipc/services/app_operations/`:

| Module                                   | Responsibility                                                 |
| ---------------------------------------- | -------------------------------------------------------------- |
| `creation`                               | Template creation, copying and failed first-prompt cleanup     |
| `naming`                                 | Display/folder renames, collision checks and case-hop rollback |
| `locations`                              | Directory selection and relocation                             |
| `metadata`                               | App reads, listing, favorites, testing flags and commands      |
| `files`, `editing`                       | File/path mutations, editor saves and local history            |
| `runtime`                                | Runtime requests, cloud status/sharing and app input           |
| `deletion`, `deletion_commit`            | Deletion admission, exclusive commit and cleanup               |
| `reset`                                  | Global reset fences and database/settings/files cleanup        |
| `versions`                               | Branch rename and current commit queries                       |
| `search`, `search_snippets`              | App/content search and UTF-8 snippet projection                |
| `screenshots`                            | Screenshot persistence, pruning and thumbnail queries          |
| `copy_directory`, `test_branch_recovery` | Shared filesystem/recovery policies                            |
| `system`, `logs`, `test_support`         | System requests, logs and test-only operations                 |

`handler_types.ts` derives request types from the existing IPC contracts.
Validation, error envelopes and query invalidation remain in the original IPC
registration wrappers; the service layer does not register its own channels.

The registration function creates one `LocalFileHistory` instance and passes it
to the edit/list/read factories. It is not initialized globally at import time.
The version lookup remains beside registration so its `__dirname` resolution is
unchanged.

Deletion still closes admission before waiting, drains admitted actors before
the database mutation, commits deletion before publishing disposal, and keeps
all fence releases in their original `finally` blocks. Reset retains its distinct
commit/failure behavior. These modules reuse the existing coordinator, deletion
queue and actor registries; they add no competing lifecycle owner.

Regression coverage lives in `app_naming_handlers.test.ts` (including real
filesystem/database edits and history isolation), `search_snippets.test.ts`, and
the existing IPC preload and app-lifecycle suites. The refactor was also checked
against the original request/helper bodies and registration sequence.
