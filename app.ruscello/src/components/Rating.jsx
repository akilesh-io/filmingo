import { StarFillIcon } from "@primer/octicons-react";

// A star icon and a value (e.g. 7.8 or "7+"). The icon scales with the surrounding text.
export default function Rating({ value, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <StarFillIcon aria-label="Rating" className="h-[0.9em] w-[0.9em]" />
      {value}
    </span>
  );
}
