"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import { ExamEvidence } from "@/components/recruiter/ExamEvidence";
export default function AttemptEvidence() {
  const { sessionId } = useParams<{ sessionId: string }>();
  return (
    <RecruiterShell>
      {() => (
        <main className="max-w-6xl mx-auto p-6 space-y-5">
          <Link className="text-sm text-indigo-300" href="/recruiter/evidence">
            ← All attempts
          </Link>
          <h1 className="text-2xl font-bold">Proctoring evidence</h1>
          <ExamEvidence key={sessionId} sessionId={sessionId} />
        </main>
      )}
    </RecruiterShell>
  );
}
