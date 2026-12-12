import { test, expect } from "@playwright/test";

test.describe("Proctored Assessment & Suspicious Evidence End-to-End Flow", () => {
  test("Captures phone/face/tab snapshots, >5s tab-away screen recording, blocks external paste & back-nav, auto-submits on 4th tab strike, and renders Assessor Evidence & Risk Alerts", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getDisplayMedia === "function"
      ) {
        const origGetDisplayMedia =
          navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getDisplayMedia = async (constraints) => {
          try {
            return await origGetDisplayMedia(constraints);
          } catch {
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 360;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#1e293b";
              ctx.fillRect(0, 0, 640, 360);
              ctx.fillStyle = "#38bdf8";
              ctx.fillText("LIVE SCREEN STREAM", 40, 60);
            }
            return canvas.captureStream(10);
          }
        };
      }
    });

    const uniqueEmail = `e2e.evidence.${Date.now()}@example.com`;
    const candidateName = "Neha Verma";
    const solutionCode = `def evaluate_requests(requests, max_requests, window_seconds):\n    # Verified E2E solution\n    return [True for _ in requests]\n`;

    // Backward compatibility for attempts issued by the original API.
    await page.goto("/");
    const init=await page.request.post("/api/sessions/start",{data:{
      name:candidateName,email:uniqueEmail,webcamConsent:true,screenConsent:true
    }});
    expect(init.status()).toBe(201);
    const credentials=await init.json();
    const sessionId=credentials.sessionId;
    await page.evaluate(creds=>localStorage.setItem("proctor_session_creds_"+creds.sessionId,JSON.stringify(creds)),credentials);
    await page.goto("/candidate/assessment/"+sessionId);
    await page.getByTestId("reconnect-media-btn").click();
    await expect(page.getByTestId("media-reconnect-modal")).toBeHidden();

    await expect(page.getByTestId("live-webcam-pip")).toContainText("REC");

    // 4. Write code & verify External Paste is Blocked
    const editor = page.getByTestId("code-editor-textarea");
    await editor.fill(solutionCode);
    await editor.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData(
        "text/plain",
        "# EXTERNAL SNIPPET THAT MUST BE BLOCKED ".padEnd(120, "x")
      );
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await expect(page.getByTestId("paste-warning-banner")).toContainText(
      "External Copy-Paste Blocked"
    );

    // 5. Trigger Phone Detection & Multiple Faces Detection -> verifies snapshots captured & uploaded
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("proctor:vision-signal", {
          detail: { type: "PHONE_DETECTED", confidence: 0.93 },
        })
      );
    });
    await expect(page.getByTestId("vision-warning-banner")).toContainText(
      "Mobile Phone Detected"
    );

    await page.waitForTimeout(300);
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("proctor:vision-signal", {
          detail: { type: "MULTIPLE_FACES", faceCount: 2 },
        })
      );
    });
    await expect(page.getByTestId("vision-warning-banner")).toContainText(
      "Multiple Faces Detected"
    );

    // 6. Verify Back Navigation Lock Modal
    await page.evaluate(() => window.history.back());
    await expect(page.getByTestId("back-navigation-modal")).toBeVisible();
    await page.getByTestId("stay-in-exam-btn").click();

    // 7. Trigger Strike 1 Tab Switch AND stay away > 5 seconds -> triggers Screen Recording + Return Snapshot!
    // Playwright normally makes every page appear focused, even in the background.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const otherTab = await page.context().newPage();
    await otherTab.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    await expect(page.getByTestId("tab-warning-banner")).toContainText(
      "Warning (1/3)"
    );

    // Wait 5.4s so >5s prolonged tab-away timer triggers screen recording, plus 3.8s for MediaRecorder clip upload
    await page.waitForTimeout(9300);

    // Return to tab -> triggers Return Snapshot!
    await page.bringToFront();
    await otherTab.close();
    await expect(page.getByText("Exam locked")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Exam locked")).toBeVisible();
    await expect(editor).not.toBeFocused();
    await page.getByRole("button", { name: "Resume exam" }).click();
    await expect(page.getByText("Exam locked")).toHaveCount(0);
    await expect(page.getByTestId("vision-warning-banner")).toContainText(
      "Prolonged Tab Absence Recorded"
    );
    await page.waitForTimeout(600);

    // 8. Trigger Strikes 2, 3, and 4 -> auto-submits exam
    for (let strike = 2; strike <= 3; strike++) {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await page.waitForTimeout(100);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    }
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page).toHaveURL(
      new RegExp(`/candidate/result/${sessionId}\\?status=SUBMITTED`)
    );

    // 9. Verify unauthenticated access to assessor evidence API is strictly rejected (401)
    const unauthCheck = await page.request.get("/api/reviewer/sessions");
    expect(unauthCheck.status()).toBe(401);

    // 10. Authenticate as Assessor & verify Risk Alerts Banner + Evidence Gallery
    await page.goto("/reviewer/sessions");
    await page
      .getByTestId("reviewer-passcode-input")
      .fill("proctor-admin-2026");
    await page.getByTestId("reviewer-login-submit").click();

    await expect(page.getByTestId("reviewer-roster-heading")).toBeVisible();
    await expect(page.getByTestId("high-risk-alert-banner")).toBeVisible();

    await page.getByTestId("roster-search-input").fill(uniqueEmail);
    const candidateRow = page.getByTestId(`roster-row-${sessionId}`);
    await expect(candidateRow.getByTestId("risk-badge-CRITICAL")).toBeVisible();
    await page.getByTestId(`view-details-${sessionId}`).click();

    // 11. Verify Assessor Evidence Dashboard displays snapshots, screen recording, risk badge, and flags
    await expect(page).toHaveURL(`/reviewer/sessions/${sessionId}`);
    await expect(page.getByTestId("audit-risk-badge")).toContainText(
      "CRITICAL RISK"
    );
    await expect(page.getByTestId("assessor-evidence-gallery")).toBeVisible();

    await expect(
      page.getByTestId("evidence-card-PHONE_DETECTED").first()
    ).toBeVisible();
    await expect(
      page.getByTestId("evidence-card-MULTIPLE_FACES").first()
    ).toBeVisible();
    await expect(
      page.getByTestId("evidence-card-MULTIPLE_TAB_SWITCH").first()
    ).toBeVisible();
    await expect(
      page.getByTestId("evidence-card-PROLONGED_TAB_RETURN_SNAPSHOT").first()
    ).toBeVisible();
    await expect(
      page.getByTestId("evidence-card-PROLONGED_TAB_SWITCH_RECORDING").first()
    ).toBeVisible();
  });
});
