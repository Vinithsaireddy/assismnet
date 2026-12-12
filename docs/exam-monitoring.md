# Recruiter exam monitoring and test report

## Run and operate

Use Node 22.13+ with native SQLite (tested on Node 26), install with `npm ci`, and configure the database and admin credentials from `.env.example`. Replace demo credentials. Set `LEGACY_REVIEWER_PASSCODE_ENABLED=false` outside development. Use HTTPS or localhost for camera APIs. Export the same DATABASE_URL for CLI jobs and the app. Run `npm run db:push` then `npm run dev`. Migration 3 adds ExamEvent and ExamReview without rewriting old records.

At /recruiter/exams create a draft, choose the camera, fullscreen, clipboard and tab rules, add a question and publish. Open the invite in a separate browser profile. The Attempts table refreshes every 15 seconds. Open an attempt and select Inspect Proctoring Evidence. Refresh events to see new reports. Notes are saved with the decision. Reload the attempt to see updated audit entries. Dismiss removes points. Confirm and Needs follow-up preserve them. None changes the grade.

After submission the exam owner or an admin can delete each event and its notes. The audit keeps actor, time, action and IDs without the image or notes. Event retention defaults to 30 days from server receipt. Expired events are removed during monitoring and dashboard access. Schedule `npm run evidence:purge` hourly in the deployment environment for idle periods. The command is provided, no scheduler installed. Apply the same deletion policy to backups and protect database files, WAL and backups with restricted access and encrypted storage. Deletion is logical. Answers, preflight results, audit metadata and legacy evidence have separate lifecycles.

## Policy and limits

Adjust browserPolicy in src/config/proctoring.ts and rebuild. Signal entries contain points, signal confidence and display reason. The values are policy estimates, not measured probabilities of cheating. Scores sum retained, non-dismissed weights, capped at 100. Moderate starts at 10, high at 30 and critical at 60. Review candidates with their context and accommodations. To appeal, candidates should contact the inviting recruiter with their attempt ID and approximate time. Record the appeal in review notes and dismiss or request follow-up. There is no in-app appeal inbox.

Only hidden-page events count toward the exam's tab limit (default three, auto-submit off). The server merges hidden reports within three seconds and suppresses other identical signals within one second. A visible-window blur must last 1.2 seconds and cannot submit. Permission setup precedes monitoring. Fullscreen requires a user gesture and is prompted rather than enforced. A hidden page may mean minimization or a system interruption. Leave automatic submission off when those are likely. If enabled, the browser flushes pending edits before reporting and the server grades saved answers at the limit. Unsaved offline work may be lost.

Monitoring reads screen.isExtended where exposed and polls camera track health every three seconds. Camera loss adds zero risk. Reconnect and reload to reacquire the camera. Copy, paste and context menu attempts are logged without content. Block paste covers all paste sources. Browser restrictions are best effort. Offline reports are not queued. After 300 accepted events per attempt the server reserves further intake only for hidden reports needed to reach the limit.

Each event can carry one webcam JPEG, no audio or clip. This bounds bandwidth and avoids streaming. The server verifies the token, active deadline, allowed type and image format, re-encodes to at most 320 by 240, and assigns IDs, time, reason and confidence. Missing images are explained. SQLite rejects updates to events. SHA-256 covers metadata and image bytes and is verified before display and review. Browser reports can be fabricated or suppressed. Hashing cannot authenticate the original scene or protect against a privileged database administrator replacing both data and hash. Isolate storage and use externally anchored signed hashes before relying on stronger guarantees.

## Verification

Run `npm test`, then `npm run build:e2e` and `npm run test:e2e` with an isolated test database and Chrome. The tests create persistent sample records in the configured database. The Phase 2 run passed 29 unit and 21 integration tests. The integration cases cover token rejection, duplicate suppression, limit submission, closed attempts, cross-owner access, decisions, audit, risk changes, JPEG validation, retention and deletion. Both Chrome flows passed with fake media. A context menu warning and reviewer dismissal exercise the exam timeline. These are functional checks only.

Manually verify prompt cancellation, blur under and over 1.2 seconds, minimizing, fullscreen exit, unplugging a webcam, reconnecting, dual displays, offline submission and keyboard-only navigation on each supported browser. These device checks remain outstanding.

## Planned vision evaluation

No calibrated vision or YOLO performance measurements are available. Precision, recall, false positives per candidate-hour and subgroup results are unmeasured. Proposed release targets are phone precision at least 95%, recall at least 80% and fewer than 0.1 false alerts per normal candidate-hour. Target attainment is unknown.

With separate informed consent, label event start/end and conditions. Hold out entire participants from tuning. Cover low, bright, mixed and backlit scenes, near and far cameras, varied angles and backgrounds, skin tones, glasses, masks, caps and low-end webcams. Include thinking, stretching, scratching, drinking and seat adjustments. Include glare, reflections, flashlight, sunlight, monitor, shadows, book, remote and smartwatch negatives. Include held, desk, occluded and screen-facing phones. Match each alert episode to one same-class overlapping label. Report matched alerts divided by alerts, matched labels divided by labels, and unmatched alerts per normal hour, with denominators for every condition. Report missing data separately. Retest on untouched participants after any tuning.
