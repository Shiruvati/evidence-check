import { Suspense } from "react";
import { ReviewWorkspace } from "@/components/review/review-workspace";

function ReviewFallback() {
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <div className="surface-card p-6">
        <div className="h-6 w-56 rounded bg-[#F1F2F4]" />
        <div className="mt-3 h-4 w-80 rounded bg-[#F5F6F8]" />
      </div>
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<ReviewFallback />}>
      <ReviewWorkspace />
    </Suspense>
  );
}
