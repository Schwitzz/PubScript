import { type ReactNode } from "react";

export interface EmptyStateProps {
  icon?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="ps-emptystate">
      {icon && <div className="ps-emptystate-icon" aria-hidden>{icon}</div>}
      <h3 className="ps-emptystate-title">{title}</h3>
      {description && <p className="ps-emptystate-desc">{description}</p>}
      {action && <div className="ps-emptystate-action">{action}</div>}
    </div>
  );
}
