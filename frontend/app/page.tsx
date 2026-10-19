import { PRODUCT_NAME } from "@/lib/brand";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{PRODUCT_NAME}</h1>
      <p className="text-lg text-neutral-600 dark:text-neutral-400">
        A GitHub App that turns a labelled issue into a reviewed, tested draft pull request.
      </p>
    </main>
  );
}
