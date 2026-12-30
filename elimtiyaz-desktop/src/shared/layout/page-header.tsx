/**
 * Page header — consistent page-title + actions row at the top of every page.
 */
import type { ReactNode } from "react";
import { cn } from "../ui/cn";

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 px-[var(--page-gutter)] py-2.5", className)}>
      <div className="space-y-1 min-w-0">
        <h1 className="text-xl font-semibold text-foreground truncate">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
