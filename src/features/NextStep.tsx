import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

export function NextStep({ children, onClick }: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="nextStep" onClick={onClick}>
      <span>{children}</span>
      <ArrowRight aria-hidden="true" />
    </button>
  );
}
