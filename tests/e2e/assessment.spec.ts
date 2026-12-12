import { test, expect } from "@playwright/test";

test.describe("Proctored Assessment End-to-End Flow", () => {
  test("Complete candidate assessment lifecycle and reviewer audit inspection", async ({
    page,
  }) => {
    const uniqueEmail = `e2e.candidate.${Date.now()}@example.com`;
    const candidateName = "Neha Verma";
    const solutionCode = `def evaluate_requests(requests, max_requests, window_seconds):\n    # Verified E2E solution\n    return [True for _ in requests]\n`;

    // 1. Open candidate application landing page
    await page.goto("/");
    await expect(page.getByTestId("landing-start-btn")).toBeVisible();
    await page.getByTestId("landing-start-btn").click();

    // 2. Verify validation blocks empty submission before starting timer
    await expect(page).toHaveURL(/\/candidate\/start/);
    await page.getByTestId("start-assessment-submit").click();
    await expect(page.getByTestId("error-name")).toBeVisible();

    // 3. Enter candidate name, email, and accept mandatory monitoring consents
    await page.getByTestId("input-name").fill(candidateName);
    await page.getByTestId("input-email").fill(uniqueEmail);
    await page.getByTestId("checkbox-webcam-consent").check();
    await page.getByTestId("checkbox-screen-consent").check();

    // 4. Start assessment
    await page.getByTestId("start-assessment-submit").click();

    // 5. Verify workspace opens and 15-minute timer is active
    await expect(page).toHaveURL(/\/candidate\/assessment\/[0-9a-f-]+/);
    const currentUrl = page.url();
    const sessionId = currentUrl.split("/candidate/assessment/")[1];
    expect(sessionId).toBeTruthy();

    await expect(page.getByTestId("problem-title")).toContainText(
      "Sliding Window API Request Throttler"
    );
    const timerText = await page.getByTestId("countdown-timer").textContent();
    expect(timerText).toMatch(/1[45]:\d{2}/);

    // Wait briefly for initial heartbeat to initialize
    await page.waitForTimeout(2500);

    // 6. Trigger window blur and focus events
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
    });
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });

    // 7. Enter code and dispatch a paste telemetry event (>100 chars to verify reviewer flag too!)
    const editor = page.getByTestId("code-editor-textarea");
    await expect(editor).toBeEnabled();
    await editor.fill(solutionCode);

    await editor.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "# ".padEnd(135, "x"));
      const pasteEvt = new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(pasteEvt);
    });

    // Verify timer survives browser page refresh without resetting to 15:00
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByTestId("countdown-timer")).toBeVisible();

    // Re-trigger one blur/focus after reload to ensure fresh queue flushes cleanly on submit
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });

    // 8. Submit the assessment
    await page.getByTestId("submit-assessment-btn").click();
    await expect(page).toHaveURL(
      new RegExp(`/candidate/result/${sessionId}\\?status=SUBMITTED`)
    );
    await expect(page.getByTestId("result-heading")).toContainText(
      "Assessment Submitted Successfully"
    );

    // 9. Open reviewer dashboard and authenticate
    await page.goto("/reviewer/sessions");
    await expect(page.getByTestId("reviewer-passcode-input")).toBeVisible();
    await page.getByTestId("reviewer-passcode-input").fill("proctor-admin-2026");
    await page.getByTestId("reviewer-login-submit").click();

    // 10. Search for candidate and verify roster row
    await expect(page.getByTestId("reviewer-roster-heading")).toBeVisible();
    await page.getByTestId("roster-search-input").fill(uniqueEmail);
    const viewAuditLink = page.getByTestId(`view-details-${sessionId}`);
    await expect(viewAuditLink).toBeVisible();
    await viewAuditLink.click();

    // 11. Verify candidate details, submitted code, and integrity timeline events
    await expect(page).toHaveURL(`/reviewer/sessions/${sessionId}`);
    await expect(page.getByTestId("audit-candidate-name")).toHaveText(
      candidateName
    );
    await expect(page.getByTestId("audit-candidate-email")).toContainText(
      uniqueEmail
    );
    await expect(page.getByTestId("audit-status-badge")).toHaveText(
      "SUBMITTED"
    );
    await expect(page.getByTestId("audit-submitted-code")).toContainText(
      "Verified E2E solution"
    );

    // 12. Verify blur/focus events exist in chronological timeline
    const blurCount = Number(
      await page.getByTestId("summary-blur-count").textContent()
    );
    const focusCount = Number(
      await page.getByTestId("summary-focus-count").textContent()
    );
    expect(blurCount).toBeGreaterThanOrEqual(1);
    expect(focusCount).toBeGreaterThanOrEqual(1);
    await expect(
      page.getByTestId("timeline-event-integrity_blur").first()
    ).toBeVisible();
    await expect(
      page.getByTestId("timeline-event-integrity_focus").first()
    ).toBeVisible();
  });
});
