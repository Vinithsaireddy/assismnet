import fs from "node:fs";
import { test, expect } from "@playwright/test";

async function useFixture(page:import("@playwright/test").Page){
    const phoneFile = process.env.EXAM_PHONE_FIXTURE;
    const phoneSrc = phoneFile
      ? "data:image/jpeg;base64," +
        fs.readFileSync(phoneFile).toString("base64")
      : "";
    // Use a local fixture to exercise real MediaPipe inference without a webcam.
    await page.addInitScript(
      ({ src, phoneSrc }) => {
        navigator.mediaDevices.getDisplayMedia=async()=>{
          const c=document.createElement("canvas"); c.width=640;c.height=480;
          return c.captureStream(5);
        };
        navigator.mediaDevices.getUserMedia = async () => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const phone = new Image();
          if (phoneSrc) {
            phone.src = phoneSrc;
            await phone.decode();
          }
          const c = document.createElement("canvas");
          c.width = 320;
          c.height = 240;
          const draw = () => {
            const ctx = c.getContext("2d")!;
            if (document.body.dataset.phone) {
              ctx.drawImage(phone, 0, 0, 320, 240);
            } else if (document.body.dataset.pair) {
              for (const x of [0, 160])
                ctx.drawImage(image, 144, 0, 160, 240, x, 0, 160, 240);
            } else ctx.drawImage(image, 64, 0, 320, 240, 0, 0, 320, 240);
          };
          draw();
          setInterval(draw, 150);
          return c.captureStream(6);
        };
      },
      {
        phoneSrc,
        src:
          "data:image/png;base64," +
          fs.readFileSync("tests/fixtures/astronaut.png").toString("base64"),
      },
    );
  return phoneFile;
}

test.describe("Exam authoring, monitoring and grading", () => {
  test("Recruiter creates & publishes multi-question exam, candidate completes camera check & autosaved exam, recruiter grades descriptive answer to PASS", async ({
    page: recruiter,
    browser,
  }) => {
    test.setTimeout(100000);
    const examTitle = `Phase 1 E2E Exam ${Date.now()}`;
    const candidateEmail = `phase1.cand.${Date.now()}@example.com`;

    // 1. Recruiter login
    await recruiter.goto("/recruiter/login");
    await recruiter
      .getByTestId("login-email-input")
      .fill(process.env.ADMIN_EMAIL || "admin@sentineleval.local");
    await recruiter
      .getByTestId("login-password-input")
      .fill(process.env.ADMIN_PASSWORD || "Admin-Password-2026");
    await recruiter.getByTestId("login-submit-btn").click();
    await expect(recruiter).toHaveURL(/\/recruiter\/exams/);
    await expect(
      recruiter.getByTestId("recruiter-exams-heading"),
    ).toBeVisible();

    // 2. Create draft exam
    await recruiter.getByTestId("open-create-exam-btn").click();
    await recruiter.getByTestId("exam-title-input").fill(examTitle);
    await recruiter
      .getByTestId("exam-instructions-input")
      .fill("Answer all questions independently.");
    await recruiter.getByTestId("exam-duration-input").fill("25");
    await recruiter.getByTestId("exam-passing-value").fill("60");
    await recruiter.getByTestId("exam-form-submit").click();

    await expect(recruiter).toHaveURL(/\/recruiter\/exams\/[0-9a-f-]+/);
    const examId = recruiter.url().split("/recruiter/exams/")[1];
    expect(examId).toBeTruthy();

    // 3. Add MCQ_SINGLE (4 marks)
    await recruiter.getByTestId("add-question-btn").click();
    await recruiter
      .getByTestId("question-type-select")
      .selectOption("MCQ_SINGLE");
    await recruiter.getByTestId("question-marks-input").fill("4");
    await recruiter
      .getByTestId("question-prompt-input")
      .fill("Which HTTP status code represents Created?");
    await recruiter.getByTestId("option-text-0").fill("200 OK");
    await recruiter.getByTestId("option-text-1").fill("201 Created");
    await recruiter.getByTestId("option-correct-1").check();
    await recruiter.getByTestId("question-save-btn").click();
    await expect(recruiter.getByTestId("question-row-0")).toBeVisible();

    // 4. Add DESCRIPTIVE (6 marks)
    await recruiter.getByTestId("add-question-btn").click();
    await recruiter
      .getByTestId("question-type-select")
      .selectOption("DESCRIPTIVE");
    await recruiter.getByTestId("question-marks-input").fill("6");
    await recruiter
      .getByTestId("question-prompt-input")
      .fill("Explain why idempotency matters in REST APIs.");
    await recruiter
      .getByTestId("descriptive-rubric-input")
      .fill("Mention safe retries without duplicate side effects.");
    await recruiter.getByTestId("question-save-btn").click();
    await expect(recruiter.getByTestId("question-row-1")).toBeVisible();

    // 5. Publish exam
    await recruiter.getByTestId("publish-exam-btn").click();
    await expect(recruiter.getByTestId("exam-status-badge")).toHaveText(
      "PUBLISHED",
    );

    const invite = await recruiter.locator("#candidate-invite").inputValue();
    expect(invite).toBe(new URL("/exam/" + examId, recruiter.url()).href);
    const candidateContext = await browser.newContext();
    const page = await candidateContext.newPage();
    const phoneFile=await useFixture(page);
    // 6. Candidate opens public invite link
    await page.goto(new URL("/", invite).href);
    await page.locator("#invite").fill(invite);
    await page.getByRole("button", { name: "Join exam" }).click();
    await expect(page).toHaveURL(invite);
    await expect(page.getByTestId("public-exam-title")).toHaveText(examTitle);

    await page.getByTestId("exam-candidate-name").fill("Riya Patel");
    await page.getByTestId("exam-candidate-email").fill(candidateEmail);

    // Run pre-exam camera check
    await page.getByTestId("run-camera-check-btn").click();
    await expect(page.getByTestId("camera-check-badge")).toContainText(
      "PASSED",
      { timeout: 15000 },
    );
    await expect(
      page.getByText(/Neutral head position calibrated/),
    ).toBeVisible();

    expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
    await page.getByTestId("exam-consent-checkbox").check();
    await page.getByTestId("exam-start-submit-btn").click();

    // 7. Candidate enters workspace
    await expect(page).toHaveURL(
      new RegExp(`/exam/${examId}/attempt/[0-9a-f-]+`),
    );
    const sessionId = page.url().split(`/exam/${examId}/attempt/`)[1];
    expect(sessionId).toBeTruthy();

    // Answer Q1 (select 201 Created)
    await expect(page.getByTestId("active-question-prompt")).toContainText(
      "Which HTTP status code",
    );
    await page.getByTestId("mcq-option-1").click();
    await expect(page.getByTestId("autosave-status")).toContainText("Saved");

    // Navigate to Q2 & answer descriptive
    await page.getByTestId("next-question-btn").click();
    await expect(page.getByTestId("active-question-prompt")).toContainText(
      "idempotency",
    );
    await page
      .getByTestId("descriptive-answer-textarea")
      .fill(
        "Idempotency allows safe retries without creating duplicate records.",
      );
    await expect(page.getByTestId("autosave-status")).toContainText("Saved");

    const response = await page.waitForResponse(
      (r) => r.url().endsWith("/vision"),
      { timeout: 15000 },
    );
    expect(await response.json()).toMatchObject({ unavailable: false });
    await page.evaluate(() => {
      document.body.dataset.pair = "true";
    });
    await expect
      .poll(
        async () => {
          const res = await recruiter.request.get(
            `/api/attempts/${sessionId}/evidence`,
          );
          return (await res.json()).events.map((e: { kind: string }) => e.kind);
        },
        { timeout: 16000 },
      )
      .toContain("MULTIPLE_FACES");
    await expect(page.getByTestId("vision-status")).toContainText(
      "multiple faces",
    );
    await expect(page.getByRole("dialog")).toContainText("Multiple faces visible");
    await page.getByRole("button",{name:"Continue exam"}).click();
    const endpoint = new URL(`/api/attempts/${sessionId}/evidence`, invite)
      .href;
    expect((await page.request.get(endpoint)).status()).toBe(401);
    if (phoneFile) {
      await page.evaluate(() => {
        document.body.dataset.phone = "yes";
      });
      await expect
        .poll(
          async () =>
            (await (await recruiter.request.get(endpoint)).json()).events.some(
              (e: { kind: string }) => e.kind.startsWith("PHONE_"),
            ),
          { timeout: 20000 },
        )
        .toBe(true);
    }
    if(phoneFile){
      await expect(page.getByRole("dialog")).toContainText(/phone detected/i);
      await page.getByRole("button",{name:"Continue exam"}).click();
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const otherTab = await page.context().newPage();
    await otherTab.bringToFront();
    await expect
      .poll(() => page.evaluate(() => document.hasFocus()))
      .toBe(false);
    await page.bringToFront();
    await otherTab.close();
    await expect(page.getByText("Exam locked")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Exam locked")).toBeVisible();
    await page.getByRole("button", { name: /Resume (exam|in fullscreen)/ }).click();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        value: true,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByText("Exam locked")).toBeVisible();
    await expect(page.getByText(/Hidden page count 1 of 3/)).toBeVisible();
    // Reload must preserve both the lock and server-saved answers.
    await page.reload();
    await expect(page.getByText("Exam locked")).toBeVisible();
    await page.getByRole("button", { name: /Resume (exam|in fullscreen)/ }).click();
    await expect(page.getByTestId("active-question-prompt")).toBeVisible();
    await page.getByTestId("q-nav-1").click();
    await expect(page.getByTestId("descriptive-answer-textarea")).toHaveValue(
      "Idempotency allows safe retries without creating duplicate records.",
    );

    await page
      .getByTestId("descriptive-answer-textarea")
      .click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(page.getByText(/Context menu requested/)).toBeVisible();
    await page.getByRole("button", { name: "Continue exam" }).click();
    // Submit exam
    await page.getByTestId("submit-exam-btn").click();
    await expect(page).toHaveURL(
      new RegExp(`/candidate/result/${sessionId}\\?status=SUBMITTED`),
    );

    const legacy = await recruiter.request.get(
      `/api/reviewer/sessions/${sessionId}`,
    );
    expect(legacy.status()).toBe(404);
    await expect(page.getByTestId("result-status-badge")).toBeVisible();
    await candidateContext.close();
    await recruiter.bringToFront();
    // 8. Recruiter checks Attempts tab & grades descriptive question
    await recruiter.goto(`/recruiter/exams/${examId}`);
    await recruiter.getByTestId("tab-attempts").click();
    await recruiter.getByTestId(`inspect-evidence-${sessionId}`).click();
    await expect(recruiter).toHaveURL("/recruiter/evidence/"+sessionId);
    await expect(recruiter.getByText(/Verified SHA-256/).first()).toBeVisible();
    await recruiter.goBack();
    await recruiter.getByTestId("tab-attempts").click();
    await recruiter.getByTestId(`grade-attempt-${sessionId}`).click();

    await expect(recruiter.getByTestId("vision-health")).toContainText(
      "samples processed",
    );
    const evidence = await (await recruiter.request.get(endpoint)).json();
    for (const kind of phoneFile
      ? ["MULTIPLE_FACES", "PHONE_"]
      : ["MULTIPLE_FACES"]) {
      expect(
        evidence.events.find((e: { kind: string }) => e.kind.startsWith(kind)),
      ).toMatchObject({
        valid: true,
        snapshot: expect.stringMatching(/^data:image\/jpeg/),
      });
    }
    await expect(recruiter.getByText(/Verified SHA-256/).first()).toBeVisible();
    await recruiter.getByLabel("Review notes").first().fill("Routine menu");
    await recruiter
      .getByRole("button", { name: "Dismiss", exact: true })
      .first()
      .click();
    await expect(
      recruiter
        .locator("#evidence p")
        .filter({ hasText: /^Dismiss/ })
        .first(),
    ).toBeVisible();
    await expect(recruiter).toHaveURL(`/recruiter/attempts/${sessionId}`);
    await expect(recruiter.getByTestId("attempt-final-result")).toHaveText(
      "PENDING REVIEW",
    );

    await recruiter.getByTestId("open-proctoring-evidence-link").click();
    await expect(recruiter).toHaveURL("/recruiter/evidence/"+sessionId);
    await expect(recruiter.locator("[data-event-id]")).toHaveCount(evidence.events.length);
    await recruiter.goBack();
    // Find descriptive grading input and grade 4 / 6 -> total 8/10 (80%) -> PASS
    const descMarksInput = recruiter
      .locator('[data-testid^="grade-marks-"]')
      .first();
    await descMarksInput.fill("4");
    const descNoteInput = recruiter
      .locator('[data-testid^="grade-note-"]')
      .first();
    await descNoteInput.fill("Clear explanation of safe retries.");
    await recruiter.locator('[data-testid^="grade-save-"]').first().click();

    await expect(recruiter.getByTestId("attempt-final-result")).toHaveText(
      "PASS",
    );
    await expect(recruiter.getByTestId("attempt-score-summary")).toContainText(
      "8 / 10 (80%)",
    );

    // 9. Verify CSV export endpoint works for authenticated recruiter
    const csvRes = await recruiter.request.get(`/api/exams/${examId}/export`);
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain(candidateEmail);
    expect(csvText).toContain("PASS");
    await recruiter.goto(`/recruiter/exams/${examId}`);
    await recruiter.getByTestId("clone-exam-btn").click();
    await expect(recruiter.getByTestId("exam-status-badge")).toHaveText(
      "DRAFT",
    );
    await recruiter.getByTestId("add-question-btn").click();
    await recruiter
      .getByTestId("question-type-select")
      .selectOption("MCQ_MULTI");
    await recruiter
      .getByTestId("question-prompt-input")
      .fill("Select all even numbers.");
    for (const [i, n] of ["2", "4", "5"].entries())
      await recruiter.getByTestId("option-text-" + i).fill(n);
    await recruiter.getByTestId("option-correct-1").check();
    await recruiter.getByTestId("question-save-btn").click();
    await expect(recruiter.getByTestId("question-row-2")).toBeVisible();
    await recruiter.getByTestId("add-question-btn").click();
    await recruiter.getByTestId("question-type-select").selectOption("CODING");
    await recruiter
      .getByTestId("question-prompt-input")
      .fill("Add two integers.");
    await recruiter.getByTestId("question-save-btn").click();
    await expect(recruiter.getByTestId("question-row-3")).toBeVisible();
  });
});

test("Standard exam uses the shared fullscreen models, notifications and evidence for both roles", async ({page,browser,baseURL})=>{
  test.setTimeout(90000);
  const phone=await useFixture(page);
  await page.goto("/");
  await page.getByTestId("landing-start-btn").click();
  await expect(page.getByTestId("public-exam-title")).toContainText("Sliding Window");
  const email="normal"+Date.now()+"@example.com";
  await page.getByTestId("exam-candidate-name").fill("Standard Candidate");
  await page.getByTestId("exam-candidate-email").fill(email);
  await page.getByTestId("run-camera-check-btn").click();
  await expect(page.getByTestId("camera-check-badge")).toContainText("PASSED",{timeout:15000});
  expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
  await page.getByTestId("exam-consent-checkbox").check();
  await page.getByTestId("exam-screen-share").click();
  await expect(page.getByTestId("exam-screen-share")).toBeDisabled();
  await page.getByTestId("exam-start-submit-btn").click();
  await expect(page.getByTestId("active-question-prompt")).toBeVisible();
  const id=page.url().split("/attempt/")[1];
  expect(id).toBeTruthy();
  await expect(page.getByTestId("vision-status")).toContainText("Phone checks active",{timeout:15000});
  expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
  await page.evaluate(()=>{document.body.dataset.pair="yes"});
  await expect(page.getByRole("dialog")).toContainText("Multiple faces visible",{timeout:17000});
  await page.getByRole("button",{name:"Continue exam"}).click();
  if(phone){
    await page.evaluate(()=>{document.body.dataset.phone="yes"});
    await expect(page.getByRole("dialog")).toContainText(/phone detected/i,{timeout:18000});
    await page.evaluate(()=>{delete document.body.dataset.phone;delete document.body.dataset.pair});
    await page.getByRole("button",{name:"Continue exam"}).click();
  }
  await page.getByTestId("submit-exam-btn").click();
  await expect(page).toHaveURL(/candidate\/result/);
  const admin=await browser.newPage({baseURL});
  const login=await admin.request.post("/api/auth/login",{data:{
    email:process.env.ADMIN_EMAIL || "admin@sentineleval.local",
    password:process.env.ADMIN_PASSWORD || "Admin-Password-2026"
  }});
  expect(login.ok()).toBe(true);
  await admin.goto("/recruiter/admin");
  await admin.getByTestId("inspect-"+id).click();
  await expect(admin.getByText(email,{exact:false})).toBeVisible();
  const endpoint="/api/attempts/"+id+"/evidence";
  const report=await (await admin.request.get(endpoint)).json();
  expect(report.attempt).toMatchObject({sessionId:id,email,status:"SUBMITTED"});
  expect(report.events).toEqual(expect.arrayContaining([expect.objectContaining({kind:"MULTIPLE_FACES",valid:true,snapshot:expect.stringContaining("data:image/jpeg")})]));
  if(phone)expect(report.events.some((item:{kind:string})=>item.kind.startsWith("PHONE_"))).toBe(true);
  if(process.env.E2E_CREATE_RECRUITER==="1"){
    const account={email:"review"+Date.now()+"@example.com",password:crypto.randomUUID(),name:"Test reviewer",role:"recruiter"};
    expect((await admin.request.post("/api/users",{data:account})).ok()).toBe(true);
    const reviewer=await browser.newPage({baseURL});
    expect((await reviewer.request.post("/api/auth/login",{data:account})).ok()).toBe(true);
    await reviewer.goto("/recruiter/evidence");
    await reviewer.getByTestId("inspect-"+id).click();
    await expect(reviewer.locator("[data-event-id]")).toHaveCount(report.events.length);
    const same=await (await reviewer.request.get(endpoint)).json();
    expect(same.events).toEqual(report.events);
    await reviewer.close();
  }
  await admin.close();
});
