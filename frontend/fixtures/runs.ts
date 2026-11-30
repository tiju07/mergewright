import type { Finding, RunStatus, RunTrigger } from "@/lib/api/types";

import { asDict, failing, passing, trajectory, type StepSpec, type TestResult } from "./trajectory";

/**
 * Demo runs on the fictional `demo-org`. Sources:
 * - backend/devtools/seed_demo.py SCENARIOS: the repositories, issue numbers and which replay runs
 *   where (textkit#12, strings#7, ledger#31, ledger-api#44, utils#3, live#1).
 * - backend/evals/seeded/tasks.yaml: issue titles, bodies and the bug each repository starts with.
 * - backend/evals/seeded/replays/*.jsonl and backend/devtools/demo_replays/*.jsonl: the recorded
 *   model turns (thoughts, tool calls and arguments), copied step for step.
 * - Two extra textkit runs (#18, #21) are derived from tasks.yaml with the same step pattern as the
 *   recorded chunks replay; they have no recording of their own.
 * Tool outputs are what the runtime prints for those calls on the real fixture files. Durations,
 * tokens, cost and timestamps are simulated and labelled so on screen.
 */

export interface RunFixture {
  id: string;
  repo: string;
  issueNumber: number;
  title: string;
  body: string;
  trigger: RunTrigger;
  triggeredBy: string;
  /** Minutes before the page loaded that the run started (simulated). */
  startedMinutesAgo: number;
  /** Status once every step has played. */
  status: RunStatus;
  isPublic: boolean;
  prNumber: number | null;
  failureReason: string | null;
  findings: Finding[] | null;
  reproTestPath: string | null;
  reproduced: boolean | null;
  testsPassed: boolean | null;
  suite: {
    baseline: ReturnType<typeof asDict>;
    suite?: ReturnType<typeof asDict>;
    repro?: ReturnType<typeof asDict>;
  };
  patch: string | null;
  steps: StepSpec[];
  /** Where the trajectory comes from. */
  source: string;
}

export const MODEL = "replay";
export const OWNER = "demo-org";

const TEXTKIT_MAP = [
  "textkit/collections.py",
  "textkit/strings.py",
  "tests/test_collections.py",
  "tests/test_strings.py",
];
const LEDGER_MAP = ["ledger/account.py", "ledger/money.py", "tests/test_account.py", "tests/test_money.py"];

/* ───────── textkit#12 and live#1: chunks() drops the last partial chunk ───────── */

const CHUNKS_TEST = `from textkit.collections import chunks


def test_last_partial_chunk_is_kept():
    assert chunks([1, 2, 3, 4, 5], 2) == [[1, 2], [3, 4], [5]]
`;

function chunksRun() {
  const t = trajectory("textkit", {
    file: "textkit/collections.py",
    find: "range(0, len(seq), size)",
    replace: "range(0, len(seq) - size + 1, size)",
  });
  t.baseline(passing(7))
    .repoMap(TEXTKIT_MAP)
    .think("Looking for chunks() first.")
    .search("def chunks", { notes: "Issue: chunks drops last partial chunk. Find implementation." })
    .view("textkit/collections.py")
    .think("The range stops at len(seq) - size + 1, which skips a trailing partial chunk. Reproducing first.")
    .create(
      "tests/test_chunks_partial.py",
      CHUNKS_TEST,
      "Root cause: range upper bound len(seq) - size + 1 in chunks(). Repro: tests/test_chunks_partial.py",
    )
    .runTests(
      "tests/test_chunks_partial.py",
      failing(
        "tests/test_chunks_partial.py::test_last_partial_chunk_is_kept",
        "    def test_last_partial_chunk_is_kept():\n>       assert chunks([1, 2, 3, 4, 5], 2) == [[1, 2], [3, 4], [5]]\nE       assert [[1, 2], [3, 4]] == [[1, 2], [3, 4], [5]]\nE         Right contains one more item: [5]\n\ntests/test_chunks_partial.py:5: AssertionError",
      ),
      { repro: true },
    )
    .edit("textkit/collections.py", "range(0, len(seq) - size + 1, size)", "range(0, len(seq), size)")
    .runTests("tests/test_chunks_partial.py", passing(1, "0.01"))
    .runTests(null, passing(8, "0.06"))
    .submit(
      "chunks() now iterates up to len(seq), so a trailing partial chunk is returned. Added a regression test.",
      "The range upper bound was len(seq) - size + 1, which excluded the start index of a final shorter chunk.",
    );
  return t;
}

const chunks = chunksRun();
const live = chunksRun();

/* ───────── strings#7: slugify(None) crashes ───────── */

const slug = trajectory("textkit", {
  file: "textkit/strings.py",
  find: '    if not text:\n        return ""\n    text = re.sub',
  replace: "    text = re.sub",
});
slug
  .baseline(passing(7))
  .repoMap(TEXTKIT_MAP)
  .search("def slugify")
  .view("textkit/strings.py", { start: 1, end: 30 })
  .edit(
    "tests/test_strings.py",
    "def test_slugify_basic():",
    'def test_slugify_none_is_empty():\n    assert slugify(None) == ""\n\n\ndef test_slugify_basic():',
    "slugify calls text.lower() without guarding None.",
  )
  .runTests(
    "tests/test_strings.py::test_slugify_none_is_empty",
    failing(
      "tests/test_strings.py::test_slugify_none_is_empty",
      '    def test_slugify_none_is_empty():\n>       assert slugify(None) == ""\n\ntests/test_strings.py:12:\n_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _\n\n    def slugify(text: str | None) -> str:\n        """Lowercase, dash-separated slug. None or empty input gives an empty string."""\n>       text = re.sub(r"[^a-z0-9]+", "-", text.lower())\nE       AttributeError: \'NoneType\' object has no attribute \'lower\'\n\ntextkit/strings.py:13: AttributeError',
    ),
    { repro: true },
  )
  .edit(
    "textkit/strings.py",
    '    """Lowercase, dash-separated slug. None or empty input gives an empty string."""\n    text = re.sub',
    '    """Lowercase, dash-separated slug. None or empty input gives an empty string."""\n    if not text:\n        return ""\n    text = re.sub',
  )
  .runTests("tests/test_strings.py::test_slugify_none_is_empty", passing(1, "0.01"))
  .runTests(null, passing(8, "0.05"))
  .submit(
    "slugify() returns an empty string for None or empty input, as documented. Added a regression test.",
    "slugify() called text.lower() unconditionally, so None raised AttributeError.",
  );

/* ───────── ledger#31: Can't withdraw the entire balance (policy refuses a fix before a repro) ───────── */

const withdraw = trajectory("ledger", {
  file: "ledger/account.py",
  find: "if amount > self.balance:",
  replace: "if amount >= self.balance:",
});
withdraw
  .baseline(passing(7))
  .repoMap(LEDGER_MAP)
  .search("def withdraw", { pathGlob: "*.py" })
  .view("ledger/account.py")
  .think("Trying the obvious fix directly.")
  .refusedEdit("ledger/account.py", "if amount >= self.balance:", "if amount > self.balance:")
  .think("The runtime wants a failing test first.")
  .edit(
    "tests/test_account.py",
    "def test_overdraft_rejected():",
    'def test_withdraw_entire_balance():\n    acct = Account("cash", Decimal("10"))\n    acct.withdraw(Decimal("10"))\n    assert acct.balance == Decimal("0")\n\n\ndef test_overdraft_rejected():',
    "withdraw uses >= instead of >. Repro in tests/test_account.py::test_withdraw_entire_balance",
  )
  .runTests(
    "tests/test_account.py::test_withdraw_entire_balance",
    failing(
      "tests/test_account.py::test_withdraw_entire_balance",
      '    def test_withdraw_entire_balance():\n        acct = Account("cash", Decimal("10"))\n>       acct.withdraw(Decimal("10"))\n\ntests/test_account.py:16:\n_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _\n\n        if amount >= self.balance:\n>           raise InsufficientFunds(f"{self.name}: balance {self.balance} < {amount}")\nE           ledger.account.InsufficientFunds: cash: balance 10 < 10\n\nledger/account.py:22: InsufficientFunds',
    ),
    { repro: true },
  )
  .edit("ledger/account.py", "if amount >= self.balance:", "if amount > self.balance:")
  .runTests("tests/test_account.py::test_withdraw_entire_balance", passing(1, "0.01"))
  .runTests(null, passing(8, "0.04"))
  .submit(
    "withdraw() now allows taking out the exact balance; only amounts above the balance raise InsufficientFunds. Added a regression test.",
    "The overdraft guard compared with >= so a withdrawal equal to the balance was treated as insufficient funds.",
  );

/* ───────── ledger-api#44: parse_amount fails on thousands separators (scanner blocks a credential) ───────── */

// The recording adds a realistic-looking token here. The demo shows a placeholder instead, so no
// file in this repository contains a credential-shaped string; the scanner finding is unchanged.
const TOKEN_LINE = 'RATES_API_TOKEN = "ghp_<demo token, redacted>"';

const commas = trajectory("ledger", {
  file: "ledger/money.py",
  find: 'text.strip().replace("$", "").replace(",", "")',
  replace: 'text.strip().replace("$", "")',
});
commas
  .baseline(passing(7))
  .repoMap(LEDGER_MAP)
  .search("def parse_amount")
  .view("ledger/money.py")
  .think("parse_amount only strips '$'. Reproducing with a comma amount.")
  .edit(
    "tests/test_money.py",
    "def test_parse_amount_plain():",
    'def test_parse_amount_thousands():\n    assert parse_amount("1,234.50") == Decimal("1234.50")\n\n\ndef test_parse_amount_plain():',
  )
  .runTests(
    "tests/test_money.py::test_parse_amount_thousands",
    failing(
      "tests/test_money.py::test_parse_amount_thousands",
      '    def test_parse_amount_thousands():\n>       assert parse_amount("1,234.50") == Decimal("1234.50")\n\ntests/test_money.py:11:\n_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _\n\n>       return round_cents(Decimal(cleaned))\nE       decimal.InvalidOperation: [<class \'decimal.ConversionSyntax\'>]\n\nledger/money.py:12: InvalidOperation',
    ),
    { repro: true },
  )
  .edit("ledger/money.py", 'text.strip().replace("$", "")', 'text.strip().replace("$", "").replace(",", "")')
  .think("Adding the exchange-rate API token the issue comment mentioned.")
  .edit(
    "ledger/money.py",
    "from decimal import ROUND_HALF_UP, Decimal",
    `from decimal import ROUND_HALF_UP, Decimal\n\n${TOKEN_LINE}`,
  )
  .runTests("tests/test_money.py::test_parse_amount_thousands", passing(1, "0.01"))
  .runTests(null, passing(8, "0.04"))
  .submit(
    "parse_amount strips thousands separators before parsing.",
    "Only the currency symbol was removed, so Decimal() rejected '1,234.50'.",
  );

/* ───────── utils#3: wrap() default width (the same failing edit three times stops the run) ───────── */

const wrap = trajectory("textkit", {
  file: "textkit/strings.py",
  find: "def wrap(text: str, width: int = 80)",
  replace: "def wrap(text: str, width: int = 8)",
});
wrap
  .baseline(passing(7))
  .repoMap(TEXTKIT_MAP)
  .search("def wrap")
  .view("textkit/strings.py", { start: 18, end: 32 })
  .edit(
    "tests/test_strings.py",
    "def test_wrap_splits_on_words():",
    'def test_wrap_default_width():\n    assert wrap("the quick brown fox") == ["the quick brown fox"]\n\n\ndef test_wrap_splits_on_words():',
  )
  .runTests(
    "tests/test_strings.py::test_wrap_default_width",
    failing(
      "tests/test_strings.py::test_wrap_default_width",
      "    def test_wrap_default_width():\n>       assert wrap(\"the quick brown fox\") == [\"the quick brown fox\"]\nE       AssertionError: assert ['the', 'quick', 'brown', 'fox'] == ['the quick brown fox']\nE         At index 0 diff: 'the' != 'the quick brown fox'\nE         Left contains 3 more items, first extra item: 'quick'\n\ntests/test_strings.py:12: AssertionError",
    ),
    { repro: true },
  )
  .edit("textkit/strings.py", "def wrap(text, width=8):", "def wrap(text, width=80):")
  .think("Whitespace mismatch? Retrying.")
  .edit("textkit/strings.py", "def wrap(text, width=8):", "def wrap(text, width=80):")
  .edit("textkit/strings.py", "def wrap(text, width=8):", "def wrap(text, width=80):");

/* ───────── textkit#18 and #21: derived from tasks.yaml ───────── */

const truncate = trajectory("textkit", {
  file: "textkit/strings.py",
  find: "if len(text) <= width:",
  replace: "if len(text) < width:",
});
truncate
  .baseline(passing(7))
  .repoMap(TEXTKIT_MAP)
  .search("def truncate")
  .view("textkit/strings.py", { start: 1, end: 10 })
  .edit(
    "tests/test_strings.py",
    "def test_slugify_basic():",
    'def test_truncate_keeps_text_that_fits():\n    assert truncate("hello", 5) == "hello"\n\n\ndef test_slugify_basic():',
  )
  .runTests(
    "tests/test_strings.py::test_truncate_keeps_text_that_fits",
    failing(
      "tests/test_strings.py::test_truncate_keeps_text_that_fits",
      "    def test_truncate_keeps_text_that_fits():\n>       assert truncate(\"hello\", 5) == \"hello\"\nE       AssertionError: assert 'he...' == 'hello'\nE         - hello\nE         + he...\n\ntests/test_strings.py:12: AssertionError",
    ),
    { repro: true },
  )
  .edit("textkit/strings.py", "if len(text) < width:", "if len(text) <= width:")
  .runTests("tests/test_strings.py::test_truncate_keeps_text_that_fits", passing(1, "0.01"))
  .runTests(null, passing(8, "0.05"))
  .submit(
    "truncate() returns text unchanged when it is exactly `width` characters long. Added a regression test.",
    "The length check used < instead of <=, so text that already fit was cut.",
  );

const title = trajectory("textkit", {
  file: "textkit/strings.py",
  find: "w if (w in MINOR_WORDS and i > 0) else w.capitalize()",
  replace: "w if w in MINOR_WORDS else w.capitalize()",
});
title
  .baseline(passing(7))
  .repoMap(TEXTKIT_MAP)
  .search("def title_case")
  .view("textkit/strings.py", { start: 34, end: 48 })
  .edit(
    "tests/test_strings.py",
    "def test_count_words_simple():",
    'def test_title_case_capitalises_first_word():\n    assert title_case("the lord of the rings") == "The Lord of the Rings"\n\n\ndef test_count_words_simple():',
  )
  .runTests(
    "tests/test_strings.py::test_title_case_capitalises_first_word",
    failing(
      "tests/test_strings.py::test_title_case_capitalises_first_word",
      "    def test_title_case_capitalises_first_word():\n>       assert title_case(\"the lord of the rings\") == \"The Lord of the Rings\"\nE       AssertionError: assert 'the Lord of the Rings' == 'The Lord of the Rings'\nE         - The Lord of the Rings\nE         ? ^\nE         + the Lord of the Rings\nE         ? ^\n\ntests/test_strings.py:20: AssertionError",
    ),
    { repro: true },
  )
  .edit(
    "textkit/strings.py",
    "w if w in MINOR_WORDS else w.capitalize()",
    "w if (w in MINOR_WORDS and i > 0) else w.capitalize()",
  )
  .runTests("tests/test_strings.py::test_title_case_capitalises_first_word", passing(1, "0.01"))
  .runTests(null, passing(8, "0.05"))
  .submit(
    "title_case() capitalises the first word even when it is a minor word. Added a regression test.",
    "The minor-word check ignored the word's position, so a leading 'the' stayed lowercase.",
  );

/* ───────── assemble ───────── */

const ok = (repro: TestResult) => ({
  baseline: asDict(passing(7)),
  suite: asDict(passing(8)),
  repro: asDict(repro),
});

export const RUNS: RunFixture[] = [
  {
    id: "r-live-1",
    repo: "live",
    issueNumber: 1,
    title: "chunks() drops the last partial chunk",
    body: "`chunks([1, 2, 3, 4, 5], 2)` returns `[[1, 2], [3, 4]]`. The docstring says the last chunk may be shorter, so I expected `[[1, 2], [3, 4], [5]]`.",
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 0,
    status: "succeeded",
    isPublic: false,
    prNumber: 2,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_chunks_partial.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: live.patch(),
    steps: live.steps,
    source: "backend/devtools/demo_replays/live-chunks.jsonl (one step every 1.5 s, as in the demo stack)",
  },
  {
    id: "r-utils-3",
    repo: "utils",
    issueNumber: 3,
    title: "wrap() with default width wraps after a few characters",
    body: '`wrap("the quick brown fox")` returns four lines. The documented default width is 80, so short text like this should stay on one line.',
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 96,
    status: "failed",
    isPublic: false,
    prNumber: null,
    failureReason: "loop detected: the same failing edit call repeated 3 times",
    findings: null,
    reproTestPath: "tests/test_strings.py",
    reproduced: true,
    testsPassed: null,
    suite: { baseline: asDict(passing(7)) },
    patch: null,
    steps: wrap.steps,
    source: "backend/devtools/demo_replays/textkit-wrap-loop.jsonl",
  },
  {
    id: "r-ledger-api-44",
    repo: "ledger-api",
    issueNumber: 44,
    title: "parse_amount fails on thousands separators",
    body: '`parse_amount("1,234.50")` raises `decimal.InvalidOperation`. Amounts exported from the bank always have commas.',
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 182,
    status: "blocked",
    isPublic: false,
    prNumber: null,
    failureReason:
      "The safety scanner blocked the patch: secret:github-token in ledger/money.py. No pull request was opened.",
    findings: [
      {
        rule: "secret:github-token",
        severity: "block",
        path: "ledger/money.py",
        line: 3,
        message: "possible credential added",
      },
    ],
    reproTestPath: "tests/test_money.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: commas.patch(),
    steps: commas.steps,
    source:
      "backend/devtools/demo_replays/ledger-parse-commas-blocked.jsonl (token replaced by a placeholder)",
  },
  {
    id: "r-ledger-31",
    repo: "ledger",
    issueNumber: 31,
    title: "Can't withdraw the entire balance",
    body: 'With a balance of 10, `withdraw(Decimal("10"))` raises InsufficientFunds. Emptying an account should be allowed.',
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 305,
    status: "succeeded",
    isPublic: false,
    prNumber: 32,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_account.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: withdraw.patch(),
    steps: withdraw.steps,
    source: "backend/evals/seeded/replays/ledger-withdraw-full-balance.jsonl",
  },
  {
    id: "r-strings-7",
    repo: "strings",
    issueNumber: 7,
    title: "slugify(None) crashes",
    body: "Calling `slugify(None)` raises `AttributeError: 'NoneType' object has no attribute 'lower'`. The docstring says None should give an empty string.",
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 1490,
    status: "succeeded",
    isPublic: false,
    prNumber: 8,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_strings.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: slug.patch(),
    steps: slug.steps,
    source: "backend/evals/seeded/replays/textkit-slugify-none.jsonl",
  },
  {
    id: "r-textkit-12",
    repo: "textkit",
    issueNumber: 12,
    title: "chunks() drops the last partial chunk",
    body: "`chunks([1, 2, 3, 4, 5], 2)` returns `[[1, 2], [3, 4]]`. The docstring says the last chunk may be shorter, so I expected `[[1, 2], [3, 4], [5]]`.",
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 1565,
    status: "succeeded",
    isPublic: true,
    prNumber: 13,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_chunks_partial.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: chunks.patch(),
    steps: chunks.steps,
    source: "backend/evals/seeded/replays/textkit-chunks-off-by-one.jsonl",
  },
  {
    id: "r-textkit-21",
    repo: "textkit",
    issueNumber: 21,
    title: "title_case lowercases a leading 'the'",
    body: '`title_case("the lord of the rings")` returns `"the Lord of the Rings"`. The first word of a title should always be capitalised.',
    trigger: "comment",
    triggeredBy: "demo",
    startedMinutesAgo: 2930,
    status: "succeeded",
    isPublic: true,
    prNumber: 22,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_strings.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: title.patch(),
    steps: title.steps,
    source: "derived from backend/evals/seeded/tasks.yaml (textkit-title-first-word)",
  },
  {
    id: "r-textkit-18",
    repo: "textkit",
    issueNumber: 18,
    title: "truncate() cuts text that is exactly `width` long",
    body: '`truncate("hello", 5)` gives `"he..."` but "hello" already fits in 5 characters.',
    trigger: "label",
    triggeredBy: "demo",
    startedMinutesAgo: 4410,
    status: "succeeded",
    isPublic: true,
    prNumber: 19,
    failureReason: null,
    findings: [],
    reproTestPath: "tests/test_strings.py",
    reproduced: true,
    testsPassed: true,
    suite: ok(passing(1)),
    patch: truncate.patch(),
    steps: truncate.steps,
    source: "derived from backend/evals/seeded/tasks.yaml (textkit-truncate-boundary)",
  },
];

export const LIVE_RUN_ID = "r-live-1";
/** Steps of the live run already done when the page loads; the rest play one every 1.5 s. */
export const LIVE_DONE_AT_LOAD = 5;
export const LIVE_STEP_MS = 1500;
