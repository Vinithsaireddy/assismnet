import React, { Suspense } from "react";
import CandidateSubmissionResultClient from "./ResultClient";

export default function CandidateSubmissionResultPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center text-sm">
          Loading submission confirmation...
        </div>
      }
    >
      <CandidateSubmissionResultClient />
    </Suspense>
  );
}
