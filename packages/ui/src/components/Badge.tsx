export type BadgeVariant = "neutral" | "accent" | "success" | "danger" | "warning";

export interface BadgeProps {
  children: string;
  variant?: BadgeVariant;
}

export function Badge({ children, variant = "neutral" }: BadgeProps) {
  return <span className={`ps-badge ps-badge-${variant}`}>{children}</span>;
}
