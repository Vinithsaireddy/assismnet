import { redirect } from "next/navigation";
import { getExamService } from "@/services/container";

export const dynamic = "force-dynamic";

export default function StandardExamEntry() {
  redirect(`/exam/${getExamService().ensureStandardExam()}`);
}
