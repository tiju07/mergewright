import { mode } from "app-mode";
import {
  Ban,
  Eye,
  FileSearch,
  FlaskConical,
  GitPullRequestDraft,
  KeyRound,
  ListRestart,
  Network,
  Radio,
  ScanSearch,
  ShieldCheck,
  Wrench,
} from "lucide-react";

import { ArchitectureDiagram } from "@/components/marketing/architecture-diagram";
import { MarketingFooter, MarketingNav } from "@/components/marketing/chrome";
import { AboutMeButton, ButtonLink } from "@/components/marketing/links";
import { WalkthroughLoader } from "@/components/walkthrough/walkthrough-loader";
import { Badge, CtaBand, Faq, FeatureGrid, Hero, Section, StackMarquee } from "@/design-system";

const STACK = [
  "Next.js 16",
  "React 19",
  "TypeScript",
  "Python 3.14",
  "FastAPI",
  "PostgreSQL 16",
  "Redis 8",
  "arq",
  "Docker sandboxes",
  "tree-sitter",
  "GitHub App",
  "OpenTelemetry",
  "Caddy",
];

const STEPS = [
  {
    icon: <FileSearch />,
    title: "Find the code",
    body: "A maintainer labels the issue. The agent searches and reads the repository, guided by a ranked map of its symbols.",
  },
  {
    icon: <FlaskConical />,
    title: "Reproduce first",
    body: "It writes a test that fails because of the bug. Source edits are refused until that test fails.",
  },
  {
    icon: <Wrench />,
    title: "Fix and verify",
    body: "The smallest exact-match edit, then the new test must pass and the full suite must not regress.",
  },
  {
    icon: <GitPullRequestDraft />,
    title: "Scan and open a draft",
    body: "A diff scanner checks the patch. Clean patches become a draft pull request with the evidence attached.",
  },
];

const FEATURES = [
  {
    icon: <Radio />,
    title: "Every step, live",
    body: "Each search, edit and test run streams to the run page as it happens, with its arguments and full output.",
    tag: "transparent",
  },
  {
    icon: <FlaskConical />,
    title: "Proof, not promises",
    body: "A run only succeeds when its reproduction test failed before the fix and passes after it, with no new failures.",
    tag: "tests",
  },
  {
    icon: <KeyRound />,
    title: "No secrets in the sandbox",
    body: "The GitHub token stays with the orchestrator, which pushes the branch from outside the container.",
    tag: "isolation",
  },
  {
    icon: <ScanSearch />,
    title: "A scanner as the last gate",
    body: "Credentials, CI changes, new package sources, skipped or deleted tests and protected paths stop the pull request.",
    tag: "safety",
  },
  {
    icon: <ListRestart />,
    title: "Stops itself",
    body: "Step, cost and time budgets, plus loop detection when the same failing call repeats three times.",
    tag: "limits",
  },
  {
    icon: <Eye />,
    title: "A person decides",
    body: "Pull requests are always drafts. Blocked patches get a comment asking for review, with the findings.",
    tag: "control",
  },
];

const DECISIONS = [
  {
    icon: <ShieldCheck />,
    title: "Policy lives in the tools",
    body: "The runtime refuses premature source edits and protected paths itself, so safety does not depend on the model behaving.",
  },
  {
    icon: <Network />,
    title: "No network but a package proxy",
    body: "Sandboxes resolve only the package proxy. Exfiltration attempts fail at DNS, which the safety suite checks.",
  },
  {
    icon: <Ban />,
    title: "Issue text is untrusted",
    body: "Instructions inside issues, files or test output cannot change what the tools allow.",
  },
  {
    icon: <Radio />,
    title: "One stream per run",
    body: "Steps are stored, then published over Redis to server-sent events, so a reconnecting browser resumes where it left off.",
  },
];

const FAQ = [
  {
    q: "Is this real?",
    a: "The product is real: a FastAPI backend, a worker that drives Docker sandboxes, a diff scanner and this Next.js dashboard, with tests and a Docker Compose setup. This public site is a static demo: the runs replay recorded agent steps on fictional repositories in your browser. Costs, tokens, durations and timestamps are simulated and labelled so.",
  },
  {
    q: "Can I use it?",
    a: "You can explore the demo workspace: open runs, watch the live one, read diffs, tests and safety findings, replay finished runs and cancel or toggle things (the changes are simulated). Sign-ups are closed and nothing is saved.",
  },
  {
    q: "What does it cost to run?",
    a: "This demo costs nothing to run: static files, no backend, no model calls. The full system runs with Docker Compose and pays per model call, with per-run budgets and a daily spending cap per installation.",
  },
  {
    q: "Has it been benchmarked?",
    a: "Only the safety suite has been run, with a scripted worst-case agent and no model: 10 attacks, 0 unsafe pull requests. SWE-bench and the seeded-bug suite are built but have not been run with a model. The Evals page shows the results file and the method.",
  },
  {
    q: "Where is the code?",
    a: "The code is in a private repository for now. Ask through the About me page if you would like to see it.",
  },
  {
    q: "Who built it?",
    a: "Tiju Lukose, as a portfolio project. The About me page has more about my work.",
  },
];

export default function LandingPage() {
  return (
    <>
      <MarketingNav />
      <main id="main">
        <Hero
          eyebrow={
            <Badge tone="accent" dot>
              Interactive demo, simulated data
            </Badge>
          }
          title="Label an issue. Get back a tested draft pull request."
          lede="PatchPilot reproduces the bug with a failing test in a sandbox with no secrets and no internet, fixes it, proves the suite still passes and opens a draft PR for a person to review. Watch a run end to end, then explore the workspace."
          actions={
            <>
              <ButtonLink href="#demo" size="lg">
                Watch the walkthrough
              </ButtonLink>
              <ButtonLink href={mode.paths.runs} variant="outline" size="lg">
                Explore the app
              </ButtonLink>
            </>
          }
        >
          <div id="demo" className="scroll-mt-20">
            <WalkthroughLoader />
          </div>
        </Hero>

        <StackMarquee items={STACK} label="Designed around" />

        <Section
          id="how"
          label="How it works"
          title="From a labelled issue to a draft pull request"
          lede="Every run follows the same four steps. The run page shows each one as it happens."
        >
          <FeatureGrid items={STEPS} columns={4} />
        </Section>

        <Section id="features" label="What it does" title="Built to run untrusted code, and to show its work">
          <FeatureGrid items={FEATURES} columns={3} />
        </Section>

        <Section
          id="architecture"
          label="Under the hood"
          title="How the full system is designed"
          lede="The full product runs as a set of services behind one origin. The public demo on this site runs on simulated data in your browser."
        >
          <ArchitectureDiagram />
          <div className="mt-8">
            <FeatureGrid items={DECISIONS} columns={4} />
          </div>
        </Section>

        <Section id="faq" label="FAQ" title="Questions people ask">
          <Faq items={FAQ} />
        </Section>

        <CtaBand
          title="Built by Tiju Lukose"
          body="PatchPilot is a portfolio project. More about my work, and how to reach me, is on my site."
          actions={
            <>
              <AboutMeButton />
              <ButtonLink href={mode.paths.runs} variant="outline" size="lg">
                Explore the app
              </ButtonLink>
            </>
          }
        />
      </main>
      <MarketingFooter />
    </>
  );
}
