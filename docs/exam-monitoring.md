# Recruiter exam monitoring and test report

## Run and operate

Use Node 22.13+ with native SQLite (tested on Node 26), install with `npm ci`, and configure the database and admin credentials from `.env.example`. Replace demo credentials. Set `LEGACY_REVIEWER_PASSCODE_ENABLED=false` outside development. Use HTTPS or localhost for camera APIs. Export the same DATABASE_URL for CLI jobs and the app. Run `npm run db:push` then `npm run dev`. Migration 3 adds ExamEvent and ExamReview. Migration 4 adds a per-attempt gaze exemption. Migration 5 stores camera sample counts, last server receipt time and last check availability, purged on the event retention schedule. The dev and build scripts verify the three bundled model checksums and copy the installed MediaPipe WASM files into public/vision. Deploy the public directory and vision/phone.onnx with the Node server.

At /recruiter/exams create a draft, choose the camera, fullscreen, clipboard and tab rules, add a question and publish. Share the candidate invitation URL or its UUID code. For remote candidates, share the reachable HTTPS deployment URL. Localhost points to each candidate's own device.

Candidates open the link directly, or paste the link or code into Join exam on the same deployment. Enter name and email, complete the camera check, accept the disclosure, start the exam, answer and submit. No recruiter account is required. New exams default to fullscreen. Existing exam settings still apply. Use the camera check button to enter fullscreen and grant camera access. If requested, start screen sharing separately. Sharing interruptions generate review events. The shared pipeline saves camera snapshots and does not record screen video. Browser controls cannot prevent switching tabs.

The standard entry at `/candidate/start` creates the built-in exam once and redirects to the same invitation page. It defaults to a 15-minute manually graded coding question, 60% to pass, required fullscreen and screen sharing, and submission on the fourth counted hidden-page event. Vision alerts never determine a grade. Both entry paths display anomaly warnings during the attempt. Model initialization failures can retry on later samples.

Open `/recruiter/evidence` or the evidence list in `/recruiter/admin`. All authenticated recruiters can inspect standard attempts. Private exam evidence is restricted to its owner and admins. Legacy attempts remain at `/reviewer/sessions`.

Recruiters open the original exam → Attempts & Results → Inspect Proctoring Evidence. The legacy reviewer passcode cannot open these records. The timeline shows the number of processed samples and last reported availability. It checks for events and review changes every four seconds while active. A zero event count does not verify that monitoring ran. Check for delayed updates or unavailable analysis. Older attempts have no sample counters. No snapshots can be recovered for missed events. Ordinary frames are discarded after processing. The Attempts table refreshes every 15 seconds. Open an attempt and select Inspect Proctoring Evidence. Refresh events to see new reports. Notes are saved with the decision. Reload the attempt to see updated audit entries. Dismiss removes points. Confirm and Needs follow-up preserve them. None changes the grade.

After submission the exam owner or an admin can delete each event and its notes. The audit keeps actor, time, action and IDs without the image or notes. Event retention defaults to 30 days from server receipt. Expired events are removed during monitoring and dashboard access. Schedule `npm run evidence:purge` hourly in the deployment environment for idle periods. The command is provided, no scheduler installed. Apply the same deletion policy to backups and protect database files, WAL and backups with restricted access and encrypted storage. Deletion is logical. Answers, preflight results, audit metadata and legacy evidence have separate lifecycles.

## Policy and limits

Adjust browserPolicy in src/config/proctoring.ts and rebuild. Signal entries contain points, signal confidence and display reason. The values are policy estimates, not measured probabilities of cheating. Scores sum retained, non-dismissed weights, capped at 100. Moderate starts at 10, high at 30 and critical at 60. Review candidates with their context and accommodations. To appeal, candidates should contact the inviting recruiter with their attempt ID and approximate time. Record the appeal in review notes and dismiss or request follow-up. There is no in-app appeal inbox.

Only hidden-page events count toward the exam's tab limit (default three, auto-submit off). The server merges hidden reports within three seconds and suppresses other identical signals within one second. A visible-window blur must last 1.2 seconds and cannot submit. Permission setup precedes monitoring. When tab monitoring is enabled, leaving the window locks the workspace immediately. Both the legacy coding workspace and monitored recruiter exams require explicit resumption. The timer continues. When session storage is available, reloading the tab preserves the lock. Legacy assessments keep their three warnings and submit on the fourth focus loss. Escape cannot dismiss this lock. If fullscreen is required, the resume action must enter fullscreen. Test device support before enabling this option. Browser code cannot prevent switching tabs or applications. Device-level restrictions require a managed kiosk environment. A hidden page may mean minimization or a system interruption. Leave automatic submission off when those are likely. If enabled, the browser flushes pending edits before reporting and the server grades saved answers at the limit. Unsaved offline work may be lost.

Monitoring reads screen.isExtended where exposed and polls camera track health every three seconds. Camera loss adds zero risk. Select Reconnect camera to reacquire the webcam, or reload the attempt. Copy, paste and context menu attempts are logged without content. Block paste covers all paste sources. Browser restrictions are best effort. Offline reports are not queued. After 300 accepted events per attempt the server reserves further intake only for hidden reports needed to reach the limit.

Each event can carry one webcam JPEG, no audio or clip. This bounds bandwidth and avoids streaming. The server verifies the token, active deadline, allowed type and image format, re-encodes to at most 320 by 240, and assigns IDs, time, reason and confidence. Missing images are explained. SQLite rejects updates to events. SHA-256 covers metadata and image bytes and is verified before display and review. Browser reports can be fabricated or suppressed. Hashing cannot authenticate the original scene or protect against a privileged database administrator replacing both data and hash. Isolate storage and use externally anchored signed hashes before relying on stronger guarantees.

## Verification

Run `npm test`, then `npm run build:e2e` and `npm run test:e2e` with an isolated test database and Chrome. The tests create persistent sample records in the configured database. The Phase 2 run passed 29 unit and 21 integration tests. The integration cases cover token rejection, duplicate suppression, limit submission, closed attempts, cross-owner access, decisions, audit, risk changes, JPEG validation, retention and deletion. Both Chrome flows passed with fake media. A context menu warning and reviewer dismissal exercise the exam timeline. These are functional checks only.

Manually verify prompt cancellation, blur under and over 1.2 seconds, minimizing, fullscreen exit, unplugging a webcam, reconnecting, dual displays, offline submission and keyboard-only navigation on each supported browser. These device checks remain outstanding.

## Question management

Use a recruiter or admin account. The legacy reviewer passcode grants review access only. A recruiter manages exams they own. Fill two or more MCQ options, mark correct answers and leave unused rows empty. Once a published exam has attempts, select Create editable copy, add questions, publish the draft and distribute its new link. Existing candidates stay on the original version. Coding questions support authoring, with manual grading pending a separate isolated runner.

## Phase 3 • Camera calibration and review

Enable camera and select face, gaze and phone checks separately in exam settings. Use the attempt timeline to disable gaze for a candidate. This exemption applies for the remainder of the attempt and writes an audit entry. Preflight measures lighting before local inference. MediaPipe Face Landmarker uses local WASM, with brightness correction for underexposed and overexposed frames. Four single-face samples establish neutral yaw, pitch, roll and horizontal iris position in browser memory. A reload uses the first four consecutive eligible frames to recalibrate. Blinks and closed eyes suppress gaze readings. Sustained pose deviation suppresses simultaneous gaze flags.

The default face and pose duration is five seconds, gaze eight. A sustained second face can have one brief dropout with at least 80% coverage and a positive current frame. Face confidence shown is the configured model acceptance threshold, not an estimate of intent or a measured probability for that event. Gaze is an approximate horizontal signal. Glasses, occlusion, typing, unusual angles and natural movements can still cause errors. A missing model or disconnected camera does not produce an absence verdict. When a model cannot load, analysis degrades and the candidate can continue. Check the actual preview before admitting a candidate. A browser can falsify landmark values even though the server validates ranges and measures sustained duration.

## Phase 4 • Phone review

At most one request is outstanding per sampler. A visible active page targets one 320 × 240 JPEG every 650 ms with normalized landmarks. With a 15 KB JPEG, base64 transport is about 31 KB/s before headers. Slower machines sample less frequently. Server inference avoids downloading YOLO to every client. Only alert frames persist. Serve over HTTPS, exclude request bodies from logs and retain evidence per exam policy. Idle in-memory tracking state is discarded on subsequent samples. Gaps over 2.5 seconds reset an episode. Deploy one Node process or use sticky sessions, as tracking is process-local. Two concurrent inferences are allowed by default. Load test before a large exam.

The server runs YOLOv8n on CPU with ONNX Runtime. A candidate phone must meet size, shape, context, brightness, contrast and boundary checks. Competing TV, laptop, remote and book detections can veto it. The desk zone is a lower-frame heuristic, hand proximity comes from landmarks, and neither proves possession. A strong phone detection beside a keyboard can supply desk context when hands are occluded. Keyboard-only support is limited to the possible-phone tier. Reflections, bright spots, monitors, watches and occlusions remain potential errors. Four of the last six frames must support a stable object, with a default three-second duration. The score combines mean model output (65%), temporal support (20%) and context (15%). Default thresholds are 0.40 for possible phone and 0.75 for high confidence. Both require review. A 30-second cooldown limits repeated alerts. No vision signal submits or grades an exam.

Tune per-exam durations and score thresholds in the recruiter form. Change shared angles, geometry, weights, timing and resource limits in `src/config/vision.ts`. Keep low below high. Review false positives first. Use a holdout set before changing production values.

Models and fixtures used here are the [MediaPipe face model](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task), [hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task), [YOLOv8n COCO ONNX export](https://huggingface.co/salim4n/yolov8n-detect-onnx) and [scikit-image astronaut fixture](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut). The ONNX file metadata identifies AGPL-3.0. Review model licensing before distribution or deployment.

## Vision test report and collection

The automated run passed 38 unit, 23 integration and 3 Chrome tests. To exercise optional role and phone checks, set `E2E_CREATE_RECRUITER=1` and `EXAM_PHONE_FIXTURE` to the absolute path of a held-phone JPEG in the isolated test environment. The standard and shared-link tests use simulated media. They check alert dialogs and persisted attempt evidence. Chrome tested a single face followed by two copies of the astronaut fixture, the multiple-face timeline entry, review, blur lock, question creation across all four types and cloning. These fixtures do not demonstrate liveness.

A tuning check repeated eight frames per five-second clip. Before tuning both positives were missed. After widening the edge comparison span and restricting the glasses exclusion to smaller objects, the [phone near a face](https://wp-pa.phonandroid.com/uploads/2023/07/iphone_visage-1.jpg) triggered. The [handheld bright phone](https://hips.hearstapps.com/hmg-prod/images/male-hands-with-mobile-phone-computer-in-the-royalty-free-image-1688578478.jpg) was initially missed when hand landmarks were missing. With keyboard context it now triggers a possible-phone warning. The astronaut negative produced zero phone alerts. The positive photos were used temporarily and are not bundled.

| Static tuning condition | True positives | Misses | False alerts |
|---|---:|---:|---:|
| Phone near face | 1 | 0 | 0 |
| Bright phone held above desk | 1 | 0 | 0 |
| Single static face | 0 | 0 | 0 |

Fixture precision 2/2, recall 2/2. These are the same photos used for tuning. Five seconds of negative stills cannot estimate candidate-hour performance. Proposed targets are at least 95% precision and 80% recall with under 0.1 false alerts per normal candidate-hour. No target is verified on independent webcam data. Fairness by skin tone, headwear, eyewear and device is unmeasured.

Use a separate consenting volunteer test session and Python 3.12 with OpenCV for recording. Production detection uses browser WASM and Node, so no Python service is required. Each clip should contain one sustained positive throughout, or no phone throughout. Label conditions without names. Chrome is required for local offline replay.

```bash
python3 -m venv .vision312
.vision312/bin/python -m pip install opencv-python-headless==4.12.0.88 numpy==2.2.6
.vision312/bin/python vision/record.py --consent --label negative --conditions glasses,window-glare,backlit
.vision312/bin/python vision/record.py --consent --label phone --conditions held,low-light
node vision/setup.mjs
npm run vision:evaluate
```

Review the labels before scoring. The evaluator reports episode precision, recall and false alerts per negative hour overall and per condition. Missing denominators are null. Keep the ignored vision/recordings directory private, obtain separate consent for optional demographic labels, and delete clips when evaluation ends. There is no automated purge of these offline research clips.

Cover low, bright, mixed and backlit scenes, near and far cameras, varied angles and backgrounds, skin tones, glasses, masks, caps and low-end webcams. Include thinking, stretching, scratching, drinking and seat adjustments. Include glare, reflections, flashlight, sunlight, monitor, shadows, book, remote and smartwatch negatives. Include held, desk, occluded and screen-facing phones.

For tuning, split by participant and device before annotation. Label boxes on a few hundred diverse frames, include empty hard-negative frames and review ambiguous labels twice. Compare raw YOLO misses with downstream rejections. Check the keyboard fallback against books, monitors and reflections around desks. If YOLO itself underperforms, fine-tune a versioned checkpoint with balanced hard negatives, preserve the COCO class mapping or update the decoder, then export to ONNX. Compare both versions on untouched volunteer clips and reject regressions by condition. No model was retrained.
