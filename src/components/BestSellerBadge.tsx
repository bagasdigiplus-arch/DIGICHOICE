import { Star } from "lucide-react";

/** Compact visual marker; eligibility is determined by the curated master list. */
export default function BestSellerBadge() {
  return (
    <span className="dc-best-seller-badge">
      <Star aria-hidden="true" fill="currentColor" />
      BEST SELLER
    </span>
  );
}
