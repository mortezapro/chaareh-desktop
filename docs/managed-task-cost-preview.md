# Managed task cost review

For Chareh AI, the composer action is **Review cost**. Preparing a request builds
the actual context and fetches the backend estimate. The chat then shows:

- The estimated credit range for the next model call.
- The spending cap for this run, authorized credit and funding account.
- An explanation that a task may require several calls; the estimate is not a
  fixed quote for the whole task. Reaching the cap pauses the run.
- **Approve and run** and **Cancel** actions tied to that exact approval ID.
- An editable budget supporting Persian/Arabic digits and up to six decimal
  places, validated as exact microcredits. Changing it disables approval until
  **Update estimate** returns a fresh quote with a new approval ID.
- A server-owned ten-minute review deadline, preparation/starting/cancellation
  states, and a retry action for a failed status fetch. Lower-bound credit or
  cap shortfalls disable execution with an explanation.

The native dialog fallback shows the same distinction. Token-allowance accounts
are described as token-funded, without inventing a credit price. Credit accounts
with missing or inconsistent estimates fail before admission. Snapshot failures
hide stale approval controls. Changing funding while reviewing invalidates the
request; run creation uses the exact payload that was previewed.

Until approval, no paid run request is sent and no recoverable approved-start
record is written. Cancelling the review starts no run. An already approved start
whose HTTP response was lost retains its existing idempotent recovery behavior.

The card uses the application's light/dark tokens, RTL layout, an estimate hero,
budget meter, funding summaries and collapsible calculation details. Decision
buttons stay outside the scrollable content so they remain visible on narrow
windows. The meter compares the upper estimate with the run cap; it does not
represent money already reserved or spent.

Checks include TaskExperiencePanel, managed_admission, managed_ai,
task_experience, credit-input, BudgetPreviewControls and preload channel tests,
plus `npm run ts`. Adapter tests use the real approval wait to verify that
revisions, acceptance and cancellation keep run creation behind the decision.
The current focused verification includes 70 tests. `npm run build` also
packages the Windows Electron application.

`node testing/cost-review/verify.mjs` renders the actual components and app CSS in
an isolated browser fixture. It verifies Persian RTL, light/dark modes, narrow
windows, budget revision, approval and cancellation and writes screenshots to
`test-results/cost-review-*.png`. This fixture uses no provider or account and is
not a packaged Electron end-to-end test.
