import { Suspense } from "react";

import { RunDetailView } from "@/components/runs/run-detail-view";
import { RunDetailSkeleton } from "@/components/runs/run-skeletons";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata({ title: "Run", path: "/runs", index: false });

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RunDetailView runId={id} />;
}

/** Any run id, rendered on request; the id streams in under Cache Components. */
export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<RunDetailSkeleton />}>
      <Detail params={params} />
    </Suspense>
  );
}
