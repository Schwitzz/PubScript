export interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
}

export function Spinner({ size = "md", label = "Loading" }: SpinnerProps) {
  return (
    <span
      className={`ps-spinner ps-spinner-${size}`}
      role="status"
      aria-label={label}
    >
      <span aria-hidden />
    </span>
  );
}
