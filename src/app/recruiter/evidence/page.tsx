"use client";
import { RecruiterShell } from "@/components/recruiter/RecruiterShell";
import { EvidenceIndex } from "@/components/recruiter/EvidenceIndex";
export default function EvidencePage() {
  return (
    <RecruiterShell>
      {() => (
        <main className="max-w-6xl mx-auto p-6">
          <EvidenceIndex />
        </main>
      )}
    </RecruiterShell>
  );
}
