import type { Repo } from "@/lib/api/types";

import { OWNER } from "./runs";
import { SOURCES } from "./sources";

/**
 * Repositories from backend/devtools/seed_demo.py: ids 5000 to 5005, installation 77, only
 * demo-org/textkit public. Each `.agent.yml` is the seeded repository's real file. `utils` is
 * shown disabled so the switch has both states.
 */
const TEXTKIT_YML = SOURCES["textkit/.agent.yml"];
const LEDGER_YML = SOURCES["ledger/.agent.yml"];

const repo = (i: number, name: string, raw: string, enabled = true): Repo => ({
  id: 5000 + i,
  full_name: `${OWNER}/${name}`,
  private: name !== "textkit",
  default_branch: "main",
  enabled,
  installation_id: 77,
  config: { raw, errors: [] },
});

export const REPOS: Repo[] = [
  repo(0, "textkit", TEXTKIT_YML),
  repo(1, "strings", TEXTKIT_YML),
  repo(2, "ledger", LEDGER_YML),
  repo(3, "ledger-api", LEDGER_YML),
  repo(4, "utils", TEXTKIT_YML, false),
  repo(5, "live", TEXTKIT_YML),
];
