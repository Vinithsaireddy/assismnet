import { NextRequest, NextResponse } from "next/server";
import { apiHandler, requireUser } from "@/lib/api/guard";
import { parseBoundedJson } from "@/lib/api/http";
import { ServiceError } from "@/services/assessmentService";
import { getAccessService } from "@/services/container";
import type { UserRole } from "@/types/exam";

export const GET = apiHandler(async (req: NextRequest) => {
  const actor = requireUser(req, ["admin"]);
  return NextResponse.json({ users: getAccessService().listUsers(actor) });
});

export const POST = apiHandler(async (req: NextRequest) => {
  const actor = requireUser(req, ["admin"]);
  const b = await parseBoundedJson<Record<string, unknown>>(req);
  if (typeof b.email !== "string" || typeof b.password !== "string")
    throw new ServiceError(400, "VALIDATION_ERROR", "Email and password are required");
  const user = getAccessService().createUser(actor, {
    email: b.email.trim(),
    name: typeof b.name === "string" ? b.name : "",
    password: b.password,
    role: (b.role as UserRole) ?? "recruiter",
  });
  return NextResponse.json({ user }, { status: 201 });
});
