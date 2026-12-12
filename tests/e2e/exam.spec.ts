import { test, expect } from "@playwright/test";

test.describe("Phase 1 Exam & Question Management E2E Flow", () => {
  test("Recruiter creates & publishes multi-question exam, candidate completes camera check & autosaved exam, recruiter grades descriptive answer to PASS", async ({
    page,
  }) => {
    const examTitle = `Phase 1 E2E Exam ${Date.now()}`;
    const candidateEmail = `phase1.cand.${Date.now()}@example.com`;

    // 1. Recruiter login
    await page.goto("/recruiter/login");
    await page
      .getByTestId("login-email-input")
      .fill(process.env.ADMIN_EMAIL || "admin@sentineleval.local");
    await page
      .getByTestId("login-password-input")
      .fill(process.env.ADMIN_PASSWORD || "Admin-Password-2026");
    await page.getByTestId("login-submit-btn").click();
    await expect(page).toHaveURL(/\/recruiter\/exams/);
    await expect(page.getByTestId("recruiter-exams-heading")).toBeVisible();

    // 2. Create draft exam
    await page.getByTestId("open-create-exam-btn").click();
    await page.getByTestId("exam-title-input").fill(examTitle);
    await page
      .getByTestId("exam-instructions-input")
      .fill("Answer all questions independently.");
    await page.getByTestId("exam-duration-input").fill("25");
    await page.getByTestId("exam-passing-value").fill("60");
    await page.getByTestId("exam-form-submit").click();

    await expect(page).toHaveURL(/\/recruiter\/exams\/[0-9a-f-]+/);
    const examId = page.url().split("/recruiter/exams/")[1];
    expect(examId).toBeTruthy();

    // 3. Add MCQ_SINGLE (4 marks)
    await page.getByTestId("add-question-btn").click();
    await page.getByTestId("question-type-select").selectOption("MCQ_SINGLE");
    await page.getByTestId("question-marks-input").fill("4");
    await page
      .getByTestId("question-prompt-input")
      .fill("Which HTTP status code represents Created?");
    await page.getByTestId("option-text-0").fill("200 OK");
    await page.getByTestId("option-text-1").fill("201 Created");
    await page.getByTestId("option-text-2").fill("404 Not Found");
    await page.getByTestId("option-text-3").fill("500 Error");
    await page.getByTestId("option-correct-1").check();
    await page.getByTestId("question-save-btn").click();
    await expect(page.getByTestId("question-row-0")).toBeVisible();

    // 4. Add DESCRIPTIVE (6 marks)
    await page.getByTestId("add-question-btn").click();
    await page.getByTestId("question-type-select").selectOption("DESCRIPTIVE");
    await page.getByTestId("question-marks-input").fill("6");
    await page
      .getByTestId("question-prompt-input")
      .fill("Explain why idempotency matters in REST APIs.");
    await page
      .getByTestId("descriptive-rubric-input")
      .fill("Mention safe retries without duplicate side effects.");
    await page.getByTestId("question-save-btn").click();
    await expect(page.getByTestId("question-row-1")).toBeVisible();

    // 5. Publish exam
    await page.getByTestId("publish-exam-btn").click();
    await expect(page.getByTestId("exam-status-badge")).toHaveText("PUBLISHED");

    // 6. Candidate opens public invite link
    await page.goto(`/exam/${examId}`);
    await expect(page.getByTestId("public-exam-title")).toHaveText(examTitle);

    await page.getByTestId("exam-candidate-name").fill("Riya Patel");
    await page.getByTestId("exam-candidate-email").fill(candidateEmail);

    // Run pre-exam camera check
    await page.getByTestId("run-camera-check-btn").click();
    await expect(page.getByTestId("camera-check-badge")).toContainText("PASSED");

    await page.getByTestId("exam-consent-checkbox").check();
    await page.getByTestId("exam-start-submit-btn").click();

    // 7. Candidate enters workspace
    await expect(page).toHaveURL(
      new RegExp(`/exam/${examId}/attempt/[0-9a-f-]+`)
    );
    const sessionId = page.url().split(`/exam/${examId}/attempt/`)[1];
    expect(sessionId).toBeTruthy();

    // Answer Q1 (select 201 Created)
    await expect(page.getByTestId("active-question-prompt")).toContainText(
      "Which HTTP status code"
    );
    await page.getByTestId("mcq-option-1").click();
    await expect(page.getByTestId("autosave-status")).toContainText("Saved");

    // Navigate to Q2 & answer descriptive
    await page.getByTestId("next-question-btn").click();
    await expect(page.getByTestId("active-question-prompt")).toContainText(
      "idempotency"
    );
    await page
      .getByTestId("descriptive-answer-textarea")
      .fill("Idempotency allows safe retries without creating duplicate records.");
    await expect(page.getByTestId("autosave-status")).toContainText("Saved");

    // Reload to verify resume after disconnect preserves server-saved answers
    await page.reload();
    await expect(page.getByTestId("active-question-prompt")).toBeVisible();
    await page.getByTestId("q-nav-1").click();
    await expect(page.getByTestId("descriptive-answer-textarea")).toHaveValue(
      "Idempotency allows safe retries without creating duplicate records."
    );

    await page.getByTestId("descriptive-answer-textarea").click({button:"right"});
    await page.keyboard.press("Escape");
    await expect(page.getByText(/Context menu requested/)).toBeVisible();
    await page.getByRole("button",{name:"Continue exam"}).click();
    // Submit exam
    await page.getByTestId("submit-exam-btn").click();
    await expect(page).toHaveURL(
      new RegExp(`/candidate/result/${sessionId}\\?status=SUBMITTED`)
    );

    const legacy = await page.request.get(`/api/reviewer/sessions/${sessionId}`);
    expect(legacy.status()).toBe(404);
    await expect(page.getByTestId("result-status-badge")).toBeVisible();
    // 8. Recruiter checks Attempts tab & grades descriptive question
    await page.goto(`/recruiter/exams/${examId}`);
    await page.getByTestId("tab-attempts").click();
    await page.getByTestId(`grade-attempt-${sessionId}`).click();

    await expect(page.getByText(/Verified SHA-256/).first()).toBeVisible();
    await page.getByLabel("Review notes").first().fill("Routine menu");
    await page.getByRole("button",{name:"Dismiss",exact:true}).first().click();
    await expect(page.locator("#evidence p").filter({hasText:/^Dismiss/}).first()).toBeVisible();
    await expect(page).toHaveURL(`/recruiter/attempts/${sessionId}`);
    await expect(page.getByTestId("attempt-final-result")).toHaveText(
      "PENDING REVIEW"
    );

    // Find descriptive grading input and grade 4 / 6 -> total 8/10 (80%) -> PASS
    const descMarksInput = page.locator('[data-testid^="grade-marks-"]').first();
    await descMarksInput.fill("4");
    const descNoteInput = page.locator('[data-testid^="grade-note-"]').first();
    await descNoteInput.fill("Clear explanation of safe retries.");
    await page.locator('[data-testid^="grade-save-"]').first().click();

    await expect(page.getByTestId("attempt-final-result")).toHaveText("PASS");
    await expect(page.getByTestId("attempt-score-summary")).toContainText(
      "8 / 10 (80%)"
    );

    // 9. Verify CSV export endpoint works for authenticated recruiter
    const csvRes = await page.request.get(`/api/exams/${examId}/export`);
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain(candidateEmail);
    expect(csvText).toContain("PASS");
  });
});
