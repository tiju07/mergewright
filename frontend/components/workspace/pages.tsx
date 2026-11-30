import { mode } from "app-mode";

import { ReposView } from "@/components/repos-view";
import { CodeBlock } from "@/components/runs/code-block";
import { ReplaysView } from "@/components/runs/replays-view";
import { RunsView } from "@/components/runs/runs-view";
import { Page } from "@/components/workspace/shell";

/** Page bodies shared by both builds; the route files only add metadata and the path. */

export function RunsPage() {
  return (
    <Page title="Runs" description="Every attempt on repositories you can access, newest first." wide>
      <mode.RequireSignIn what="your runs" next={mode.paths.runs}>
        <RunsView />
      </mode.RequireSignIn>
    </Page>
  );
}

export function ReplaysPage() {
  return (
    <Page
      title="Replays"
      description="Finished runs on the public demo repository. Open one and press play to watch it step by step. Replays are read-only; visitors can't start runs."
      wide
    >
      <ReplaysView />
    </Page>
  );
}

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
  ["setup", "Commands run once before the agent starts, for example installing dependencies."],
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

export function ReposPage() {
  return (
    <Page
      title="Repositories"
      description="Turn the agent on or off per repository and check how it reads each repository's configuration."
      wide
    >
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Installed repositories" className="min-w-0">
          <mode.RequireSignIn what="your repositories" next={mode.paths.repos}>
            <ReposView />
          </mode.RequireSignIn>
        </section>
        <aside aria-labelledby="config-h" className="grid min-w-0 content-start gap-4">
          <h2 id="config-h" className="text-[15px] font-medium">
            Configure with .agent.yml
          </h2>
          <p className="text-sm text-fg-muted">
            Commit an <code className="font-mono text-[13px]">.agent.yml</code> at the repository root. Every
            key is optional.
          </p>
          <CodeBlock code={EXAMPLE} lang="yaml" label="Example .agent.yml" />
          <dl className="grid gap-3 text-sm">
            {FIELDS.map(([k, v]) => (
              <div key={k}>
                <dt className="font-mono text-xs text-fg">{k}</dt>
                <dd className="text-fg-muted">{v}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </Page>
  );
}
