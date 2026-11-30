import { ReplaysPage } from "@/components/workspace/pages";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata({
  title: "Replays",
  description:
    "Watch recorded runs on the public demo repository, step by step: reproduce, fix, verify, open a draft PR.",
  path: "/replays",
});

export default ReplaysPage;
