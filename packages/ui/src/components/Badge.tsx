export type BadgeVariant = "neutral" | "accent" | "success" | "danger" | "warning";

export interface BadgeProps {
  children: string;
  variant?: BadgeVariant;
  title?: string;
}

export function Badge({ children, variant = "neutral", title }: BadgeProps) {
  return <span className={`ps-badge ps-badge-${variant}`} title={title}>{children}</span>;
}
