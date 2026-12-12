import { test, expect } from "@playwright/test";

test.describe("Proctored Assessment End-to-End Flow", () => {
  test("Enforces camera & screen permissions, live camera, external paste block, 3-strike tab rule, back-nav lock, and reviewer audit", async ({
    page,
  }) => {
    // Provide synthetic canvas stream fallback for headless getDisplayMedia if OS display server is headless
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
            }
            return canvas.captureStream(5);
          }
        };
      }
    });

    const uniqueEmail = `e2e.candidate.${Date.now()}@example.com`;
    const candidateName = "Neha Verma";
    const solutionCode = `def evaluate_requests(requests, max_requests, window_seconds):\n    # Verified E2E solution\n    return [True for _ in requests]\n`;

    // 1. Open candidate application landing page
    await page.goto("/");
    await expect(page.getByTestId("landing-start-btn")).toBeVisible();
    await page.getByTestId("landing-start-btn").click();

    // 2. Verify compulsory permission gate blocks proceeding without Camera & Screen Share
    await expect(page).toHaveURL(/\/candidate\/start/);
    await page.getByTestId("input-name").fill(candidateName);
    await page.getByTestId("input-email").fill(uniqueEmail);
    await page.getByTestId("checkbox-webcam-consent").check();
    await page.getByTestId("checkbox-screen-consent").check();

    await page.getByTestId("start-assessment-submit").click();
    await expect(page.getByTestId("error-camera-permission")).toBeVisible();
    await expect(page.getByTestId("error-screen-permission")).toBeVisible();

    // 3. Grant Compulsory Camera & Screen Share Permissions
    await page.getByTestId("grant-camera-btn").click();
    await expect(page.getByTestId("camera-granted-badge")).toBeVisible();

    await page.getByTestId("grant-screen-btn").click();
    await expect(page.getByTestId("screen-granted-badge")).toBeVisible();

    // 4. Start assessment
    await page.getByTestId("start-assessment-submit").click();

    // 5. Verify workspace opens, live camera PiP is ON, and 15-minute timer is active
    await expect(page).toHaveURL(/\/candidate\/assessment\/[0-9a-f-]+/);
    const currentUrl = page.url();
    const sessionId = currentUrl.split("/candidate/assessment/")[1];
    expect(sessionId).toBeTruthy();

    await expect(page.getByTestId("live-webcam-pip")).toContainText("REC");
    await expect(page.getByTestId("proctoring-indicator")).toContainText(
      "Cam: ON"
    );
    await expect(page.getByTestId("proctoring-indicator")).toContainText(
      "Screen: ON"
    );

    const timerText = await page.getByTestId("countdown-timer").textContent();
    expect(timerText).toMatch(/1[45]:\d{2}/);

    // 6. Verify External Copy-Paste is BLOCKED with warning, while typing / internal copy-paste works
    const editor = page.getByTestId("code-editor-textarea");
    await expect(editor).toBeEnabled();
    await editor.fill(solutionCode);

    // Attempt external paste -> prevented & displays red paste-warning-banner
    const wasPrevented = await editor.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "# EXTERNAL SNIPPET THAT MUST BE BLOCKED ".padEnd(120, "x"));
      const pasteEvt = new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      return !el.dispatchEvent(pasteEvt);
    });
    expect(wasPrevented).toBe(true);
    await expect(page.getByTestId("paste-warning-banner")).toContainText(
      "External Copy-Paste Blocked"
    );
    // Editor value must NOT contain the external snippet
    await expect(editor).toHaveValue(solutionCode);

    // 7. Verify Browser Back Navigation Lock opens modal instead of leaving exam
    await page.evaluate(() => {
      window.history.back();
    });
    await expect(page.getByTestId("back-navigation-modal")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/candidate/assessment/${sessionId}`));
    await page.getByTestId("stay-in-exam-btn").click();
    await expect(page.getByTestId("back-navigation-modal")).toBeHidden();

    // 8. Verify Tab Switch Warnings (Strike 1 of 3 shows warning with 2 chances remaining)
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
    });
    await expect(page.getByTestId("tab-warning-banner")).toContainText(
      "Warning (1/3)"
    );
    await expect(page.getByTestId("tab-warning-banner")).toContainText(
      "2 chances remaining"
    );
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });

    // 9. Trigger Strikes 2, 3, and 4 -> 4th strike must AUTO-SUBMIT the exam immediately!
    for (let strike = 2; strike <= 3; strike++) {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await page.waitForTimeout(80);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    }
    await expect(page.getByTestId("tab-warning-banner")).toContainText(
      "Final Warning (3/3)"
    );

    // 4th tab switch exceeds 3 chances -> Auto-submits!
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page).toHaveURL(
      new RegExp(`/candidate/result/${sessionId}\\?status=SUBMITTED`)
    );
    await expect(page.getByTestId("result-heading")).toContainText(
      "Assessment Submitted Successfully"
    );

    // 10. Open reviewer dashboard and authenticate
    await page.goto("/reviewer/sessions");
    await expect(page.getByTestId("reviewer-passcode-input")).toBeVisible();
    await page
      .getByTestId("reviewer-passcode-input")
      .fill("proctor-admin-2026");
    await page.getByTestId("reviewer-login-submit").click();

    // 11. Search for candidate and inspect detailed audit
    await expect(page.getByTestId("reviewer-roster-heading")).toBeVisible();
    await page.getByTestId("roster-search-input").fill(uniqueEmail);
    const viewAuditLink = page.getByTestId(`view-details-${sessionId}`);
    await expect(viewAuditLink).toBeVisible();
    await viewAuditLink.click();

    // 12. Verify candidate details, submitted code, blocked external paste flag, and 4 blur events
    await expect(page).toHaveURL(`/reviewer/sessions/${sessionId}`);
    await expect(page.getByTestId("audit-candidate-name")).toHaveText(
      candidateName
    );
    await expect(page.getByTestId("audit-submitted-code")).toContainText(
      "Verified E2E solution"
    );
    await expect(page.getByTestId("audit-submitted-code")).not.toContainText(
      "EXTERNAL SNIPPET"
    );

    const blurCount = Number(
      await page.getByTestId("summary-blur-count").textContent()
    );
    expect(blurCount).toBe(4);
    await expect(page.getByTestId("integrity-flags-list")).toContainText(
      "Blocked External Copy-Paste Attempt Detected"
    );
    await expect(page.getByTestId("integrity-flags-list")).toContainText(
      "Frequent Tab / Window Switches"
    );
  });
});
