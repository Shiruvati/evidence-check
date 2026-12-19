import type { Metadata } from "next";
import { EvaluationsWorkspace } from "@/components/evaluations/evaluations-workspace";

export const metadata: Metadata = {
  title: "Evaluations — Evidence Check",
  description:
    "Compare Page only, Page + order, and Full trace verification checks across 24 synthetic cases.",
};

export default function EvaluationsPage() {
  return <EvaluationsWorkspace />;
}
