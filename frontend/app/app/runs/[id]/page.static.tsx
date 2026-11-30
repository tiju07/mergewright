import { RunDetailView } from "@/components/runs/run-detail-view";
import { RUNS } from "@/fixtures/runs";
import { pageMetadata } from "@/lib/metadata";

export const dynamicParams = false;

/** One page per demo run. */
export function generateStaticParams() {
  return RUNS.map((r) => ({ id: r.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = RUNS.find((r) => r.id === id);
  return pageMetadata({
    title: run ? `#${run.issueNumber} ${run.title}` : "Run",
    path: `/app/runs/${id}/`,
    index: false,
  });
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RunDetailView runId={id} />;
}
