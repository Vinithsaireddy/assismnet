import { vision } from "@/config/vision";
import type { Alert } from "@/lib/proctoring/tracker";
import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { z } from "zod";
import {
  browserPolicy as policy,
  type ProctoringConfig,
  type Signal,
} from "@/config/proctoring";
import { ServiceError } from "@/services/assessmentService";

const input = z
  .object({
    kind: z.custom<Signal>(
      (v) => typeof v === "string" && Object.hasOwn(policy.signals, v),
    ),
    snapshot: z
      .string()
      .max(120000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)
      .optional(),
  })
  .strict();

export async function prepareEvent(raw: unknown, p: ProctoringConfig) {
  const parsed = input.safeParse(raw);
  if (!parsed.success)
    throw new ServiceError(400, "BAD_EVENT", "Invalid browser event");
  const { kind, snapshot } = parsed.data;
  const enabled = {
    HIDDEN: p.tabSwitch.enabled,
    BLUR: p.tabSwitch.enabled,
    MULTIPLE_DISPLAYS: p.tabSwitch.enabled,
    FULLSCREEN_EXIT: p.fullscreenRequired,
    CAMERA_LOST: p.cameraRequired,
    SCREEN_LOST:p.screenShareRequired,
    COPY: true,
    PASTE: true,
    CONTEXT_MENU: true,
  };
  if (!enabled[kind] || (snapshot && !p.cameraRequired))
    throw new ServiceError(400, "DISABLED", "Monitoring disabled");
  return { kind, image: snapshot ? await decodeImage(snapshot) : null };
}
export async function decodeImage(snapshot: string) {
  try {
    const frame = sharp(Buffer.from(snapshot.split(",")[1], "base64"), {
      limitInputPixels: 640 * 480,
    });
    if ((await frame.metadata()).format !== "jpeg") throw Error();
    return await frame
      .resize({ width: 320, height: 240, fit: "inside" })
      .jpeg()
      .toBuffer();
  } catch {
    throw new ServiceError(400, "BAD_IMAGE", "Invalid JPEG");
  }
}

function digest(row: Record<string, unknown>) {
  const keys = [
    "id",
    "sessionId",
    "examId",
    "candidateId",
    "kind",
    "created",
    "purgeAt",
    "confidence",
    "reason",
    "points",
    "counted",
  ];
  return createHash("sha256")
    .update(JSON.stringify(keys.map((k) => row[k])))
    .update((row.image as Uint8Array) ?? "")
    .digest("hex");
}

export class Monitor {
  constructor(
    private db: DatabaseSync,
    private now: Date,
  ) {
    db.prepare("DELETE FROM VisionHealth WHERE purgeAt<=?").run(
      now.toISOString(),
    );
    db.prepare("DELETE FROM ExamEvent WHERE purgeAt<=?").run(now.toISOString());
  }

  health(sessionId: string) {
    return (
      this.db
        .prepare(
          "SELECT samples,lastSample,faceState,phoneState FROM VisionHealth WHERE sessionId=?",
        )
        .get(sessionId) ?? null
    );
  }

  sample(
    sessionId: string,
    faceState: string,
    phoneState: string,
    retentionDays: number,
  ) {
    const now = this.now.toISOString();
    this.db
      .prepare(
        `INSERT INTO VisionHealth(sessionId,samples,lastSample,faceState,phoneState,purgeAt)
      SELECT id,1,?,?,?,? FROM AssessmentSession WHERE id=? AND status='IN_PROGRESS' AND expiresAt>?
      ON CONFLICT(sessionId) DO UPDATE SET samples=samples+1,lastSample=excluded.lastSample,
        faceState=excluded.faceState,phoneState=excluded.phoneState,purgeAt=excluded.purgeAt`,
      )
      .run(
        now,
        faceState,
        phoneState,
        new Date(+this.now + retentionDays * 86400000).toISOString(),
        sessionId,
        now,
      );
  }

  summary(sessionId: string) {
    const row = this.db
      .prepare(
        `SELECT count(*) n, sum(counted) switches, max(updated) lastReview,
      sum(CASE WHEN decision='Dismiss' THEN 0 ELSE points END) score
      FROM ExamEvent LEFT JOIN ExamReview ON eventId=id WHERE sessionId=?`,
      )
      .get(sessionId)!;
    const riskScore = Math.min(100, Number(row.score));
    return {
      riskScore,
      evidenceCount: Number(row.n),
      lastReview: row.lastReview as string | null,
      tabSwitchCount: Number(row.switches),
      riskLevel:
        riskScore >= policy.critical
          ? ("CRITICAL" as const)
          : riskScore >= policy.high
            ? ("HIGH" as const)
            : riskScore >= policy.moderate
              ? ("MODERATE" as const)
              : ("LOW" as const),
      isHighRiskAlert: riskScore >= policy.high,
    };
  }

  record(
    sessionId: string,
    examId: string,
    candidateId: string,
    p: ProctoringConfig,
    event:
      Awaited<ReturnType<typeof prepareEvent>> | (Alert & { image: Buffer }),
  ) {
    const { kind, image } = event;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const created = this.now.toISOString();
      const active = this.db
        .prepare(
          "SELECT id FROM AssessmentSession WHERE id=? AND status='IN_PROGRESS' AND expiresAt>?",
        )
        .get(sessionId, created);
      if (!active) throw new ServiceError(409, "CLOSED", "Attempt closed");
      const last = this.db
        .prepare(
          "SELECT created FROM ExamEvent WHERE sessionId=? AND kind=? ORDER BY created DESC LIMIT 1",
        )
        .get(sessionId, kind);
      const gap = last
        ? +this.now - Date.parse(String(last.created))
        : Infinity;
      const [weight, confidence, description] =
        "reason" in event
          ? ([
              vision.weights[event.kind],
              event.confidence,
              event.reason,
            ] as const)
          : policy.signals[event.kind];
      const counted = Number(kind === "HIDDEN");
      const before = this.summary(sessionId);
      const accepted =
        gap >= (counted ? policy.mergeMs : policy.duplicateMs) &&
        (before.evidenceCount < policy.maxEvents ||
          (counted && before.tabSwitchCount < p.tabSwitch.maxViolations));
      if (accepted) {
        const reason =
          description +
          (image
            ? ""
            : p.cameraRequired
              ? " • Snapshot unavailable"
              : " • Camera disabled");
        const purgeAt = new Date(
          +this.now + p.retentionDays * 86400000,
        ).toISOString();
        const row = {
          id: randomUUID(),
          sessionId,
          examId,
          candidateId,
          kind,
          created,
          purgeAt,
          confidence,
          reason,
          points: weight,
          counted,
          image,
        };
        this.db
          .prepare("INSERT INTO ExamEvent VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(...Object.values(row), digest(row));
      }
      this.db.exec("COMMIT");
      return {
        accepted,
        count: before.tabSwitchCount + (accepted ? counted : 0),
      };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  timeline(sessionId: string) {
    return this.db
      .prepare(
        `SELECT e.*,decision,notes,reviewer,updated FROM ExamEvent e
      LEFT JOIN ExamReview ON eventId=id WHERE sessionId=? ORDER BY created DESC`,
      )
      .all(sessionId)
      .map((row) => {
        const valid = digest(row) === row.digest;
        const { image, ...event } = row;
        return {
          ...event,
          valid,
          snapshot:
            valid && image
              ? "data:image/jpeg;base64," +
                Buffer.from(image as Uint8Array).toString("base64")
              : null,
        };
      });
  }

  change(
    sessionId: string,
    reviewer: string,
    raw: unknown,
    audit: (action: string, id: string) => void,
  ) {
    const parsed = z
      .discriminatedUnion("decision", [
        z.object({ id: z.string().uuid(), decision: z.literal("Delete") }),
        z.object({
          id: z.string().uuid(),
          decision: z.enum(["Dismiss", "Confirm", "Needs follow-up"]),
          notes: z.string().trim().max(2000),
        }),
      ])
      .safeParse(raw);
    if (!parsed.success)
      throw new ServiceError(400, "BAD_REVIEW", "Invalid review");
    const data = parsed.data;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const event = this.db
        .prepare("SELECT * FROM ExamEvent WHERE id=? AND sessionId=?")
        .get(data.id, sessionId);
      if (!event)
        throw new ServiceError(404, "MISSING", "Evidence unavailable");
      if (data.decision === "Delete") {
        if (
          this.db
            .prepare(
              "SELECT id FROM AssessmentSession WHERE id=? AND status='IN_PROGRESS'",
            )
            .get(sessionId)
        )
          throw new ServiceError(
            409,
            "ACTIVE",
            "Delete after the attempt ends",
          );
        this.db.prepare("DELETE FROM ExamEvent WHERE id=?").run(data.id);
      } else {
        if (digest(event) !== event.digest)
          throw new ServiceError(409, "DAMAGED", "Integrity check failed");
        this.db
          .prepare("INSERT OR REPLACE INTO ExamReview VALUES (?,?,?,?,?)")
          .run(
            data.id,
            data.decision,
            data.notes,
            reviewer,
            this.now.toISOString(),
          );
      }
      audit(data.decision, data.id);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}
