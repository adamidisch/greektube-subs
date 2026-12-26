# GreekTube 8.0 · Phase 1

Private administrator workspace. One draft per video in the shared admin workspace. The public player has no draft access. Approval unlocks aligned EN and EL SRT downloads. The existing manual import is a separate publication action that requires rights and review. Chapter suggestions stay with the draft. The previous batch driver now holds clean full runs for explicit owner approval.

## Deployment boundary

Both branches are disabled until configured. Do not merge this UI alone. It replaces the old automatic entry points. Manual import remains available. Do not point test runs at a live database.

1. In a separate environment, install the matching Platform Foundation branch. Grant only the signed greektube app the policy fields allow_subtitle and allow_greektube_drafts. The optional greektube_draft_max_bytes overrides the existing context limit for this mode only and is capped at 256000 bytes. Keep daily quotas. Verify provider availability, Gateway ZDR enforcement, model identifiers and the reservation rates before enabling any paid work.
2. Use the existing admin secret, isolated database, native caption credentials, workflow setup and Foundation signing secret. Set FOUNDATION_SEARCHAI_URL to the matching isolated service. Set positive GT_DRAFT_JOB_USD and GT_DRAFT_MONTH_USD with GREEKTUBE_DRAFTS_ENABLED=1 only in the approved environment. Preview is blocked. GT_DRAFT_SONNET=1 enables one optional meaning correction followed by independent recheck. Leave it unset by default.
3. Save a video. Open the private draft as an admin. Review the budget before starting. Refresh manually. Reopening does not start work. No self-scheduled retries. A stale run can be resumed after six minutes. Reservations for uncertain charges are retained. The UTC monthly ledger covers draft AI only. Native captions and hosting have separate costs. The displayed estimate extrapolates one experiment and is not a price quote.
4. Check audio at the linked timestamps. Text edits rerun local checks on save. Listen again after changing a flagged line. An English correction preserves the original and requires confirmation. Approval freezes the reviewed text. Download both files before manual publication. Delete-video purges the private record. The monthly aggregate retains no video id.
5. Turn off GREEKTUBE_DRAFTS_ENABLED to stop subsequent steps and access. An already submitted request can still incur cost. Revert both branches to restore the prior UI.

## Local verification

Run scripts/with-local-postgres.sh scripts/private-drafts.test.mjs with a local PostgreSQL installation. Run the existing auto-batched suite and node --experimental-strip-types scripts/video-chapters.test.mjs. The Foundation repository includes test/greektube-draft.test.js. Use synthetic responses. No external credentials are required.

## Limits of this phase

Timing inside a source caption is estimated. Native captions can contain ASR errors. Duration and final coverage checks cannot prove every word was spoken. Long transcripts exceeding the context cap stop instead of being sampled. Width and reading speed checks use character counts. Check actual device playback and fonts separately. The independent model reviews generated Greek and optional repairs. Manual edits depend on the administrator. The draft is never published by the workflow.
