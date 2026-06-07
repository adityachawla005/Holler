import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  // Base styles shared by all variants
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        /** default — emerald tint (low severity / informational) */
        default: "",
        /** high — red-tinted (critical / high severity) */
        high: "",
        /** medium — yellow-tinted (moderate severity) */
        medium: "",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

// Variant-specific inline styles so we don't need Tailwind config changes
const variantStyles: Record<string, React.CSSProperties> = {
  default: {
    background: "rgba(16,185,129,0.12)",
    border: "1px solid rgba(16,185,129,0.3)",
    color: "#6ee7b7",
  },
  high: {
    background: "rgba(239,68,68,0.12)",
    border: "1px solid rgba(239,68,68,0.3)",
    color: "#fca5a5",
  },
  medium: {
    background: "rgba(234,179,8,0.12)",
    border: "1px solid rgba(234,179,8,0.3)",
    color: "#fde68a",
  },
};

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant = "default", style, ...props }: BadgeProps) {
  const resolvedVariant = variant ?? "default";
  return (
    <span
      className={cn(badgeVariants({ variant }), className)}
      style={{ ...variantStyles[resolvedVariant], ...style }}
      {...props}
    />
  );
}
