import type { Metadata } from "next";
import { Suspense } from "react";

import { RunDetailView } from "@/components/runs/run-detail-view";
import { RunDetailSkeleton } from "@/components/runs/run-skeletons";

export const metadata: Metadata = { title: "Run", robots: { index: false } };

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RunDetailView runId={id} />;
}

export default function RunPage({ params }: PageProps<"/runs/[id]">) {
  return (
    <Suspense fallback={<RunDetailSkeleton />}>
      <Detail params={params} />
    </Suspense>
  );
}
