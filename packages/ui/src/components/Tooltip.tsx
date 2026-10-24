import { type ReactNode } from "react";

export interface TooltipProps {
  content: string;
  children: ReactNode;
  /** Placement hint. Defaults to "top". */
  placement?: "top" | "bottom" | "left" | "right";
}

export function Tooltip({ content, children, placement = "top" }: TooltipProps) {
  return (
    <span className="ps-tooltip-wrap" data-placement={placement}>
      {children}
      <span className="ps-tooltip" role="tooltip">{content}</span>
    </span>
  );
}
