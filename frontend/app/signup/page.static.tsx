import { MarketingNav } from "@/components/marketing/chrome";
import { ClosedAuthCard } from "@/design-system";
import { pageMetadata } from "@/lib/metadata";
import { PRODUCT_NAME } from "@/lib/site";

export const metadata = pageMetadata({ title: "Create an account", path: "/signup/", index: false });

/** Closed in the static demo: the form is visible, disabled, and explains why. */
export default function Page() {
  return (
    <>
      <MarketingNav />
      <main id="main" className="container-x grid min-h-[calc(100dvh-3.5rem)] place-items-center py-16">
        <ClosedAuthCard product={PRODUCT_NAME} mode="signup" />
      </main>
    </>
  );
}
