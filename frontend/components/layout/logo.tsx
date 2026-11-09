import { PRODUCT_NAME } from "@/lib/brand";

/** Mark: a draft-PR branch whose second commit is outlined (not merged). */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={className}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0" fill="none">
        <circle cx="6" cy="5" r="2.25" className="fill-primary" />
        <circle cx="6" cy="19" r="2.25" className="fill-primary" />
        <path d="M6 7.25v9.5" stroke="currentColor" strokeWidth="1.75" className="text-primary" />
        <path
          d="M6 12h6.5a4 4 0 0 1 4 4v.75"
          stroke="currentColor"
          strokeWidth="1.75"
          className="text-primary"
        />
        <circle
          cx="16.5"
          cy="19"
          r="2.25"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="2 1.6"
          className="text-primary"
        />
      </svg>
      <span className="font-semibold tracking-tight">{PRODUCT_NAME}</span>
    </span>
  );
}
