import type { Metadata } from "next";

import { ReposView } from "@/components/repos-view";
import { CodeBlock } from "@/components/runs/code-block";

export const metadata: Metadata = { title: "Repositories", robots: { index: false } };

const EXAMPLE = `language: python            # python | javascript | typescript
setup:
  - pip install -e ".[test]"  # runs in the sandbox, through the package proxy
test_command: python -m pytest -q
test_selector_template: "{test_command} {selector}"
allowed_paths: ["src/**", "tests/**"]
protected_paths: ["src/migrations/**"]  # added to the built-in list
max_steps: 40
max_cost_usd: 1.50
max_wall_s: 1200`;

const FIELDS: [string, string][] = [
  ["language", "Picks the sandbox image and default test command."],
  ["setup", "Commands run once before the agent starts, e.g. installing dependencies."],
  ["test_command", "How to run the whole suite. The baseline and the final check use it."],
  ["test_selector_template", "How to run one test; must contain {selector}."],
  ["allowed_paths", "Globs the agent may change. Anything else is refused and blocked by the scanner."],
  [
    "protected_paths",
    "Extra globs that are always off limits, on top of CI workflows, secrets and this file.",
  ],
  [
    "max_steps, max_cost_usd, max_wall_s",
    "Tighter per-repository budgets. They can't exceed the installation's limits.",
  ],
];

export default function ReposPage() {
  return (
    <div className="mx-auto grid w-full max-w-screen-2xl gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
      <section aria-labelledby="repos-h" className="flex min-w-0 flex-col gap-6">
        <div>
          <h1 id="repos-h" className="text-2xl font-semibold tracking-tight">
            Repositories
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Turn the agent on or off per repository and check how it reads each repository's configuration.
          </p>
        </div>
        <ReposView />
      </section>
      <aside aria-labelledby="config-h" className="flex min-w-0 flex-col gap-4">
        <h2 id="config-h" className="text-lg font-semibold">
          Configure with .agent.yml
        </h2>
        <p className="text-sm text-muted-foreground">
          Commit an <code>.agent.yml</code> at the repository root. Every key is optional.
        </p>
        <CodeBlock code={EXAMPLE} lang="yaml" label="Example .agent.yml" />
        <dl className="flex flex-col gap-3 text-sm">
          {FIELDS.map(([k, v]) => (
            <div key={k}>
              <dt className="font-mono text-xs">{k}</dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}
