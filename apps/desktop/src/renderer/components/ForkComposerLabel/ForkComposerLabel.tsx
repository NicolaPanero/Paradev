import type { ReactNode } from "react";

/** The name of a control of the composer, only where the composer is wide enough. */
export function ForkComposerLabel({ children }: { children: ReactNode }) {
	return (
		<span
			aria-hidden
			className="hidden pr-1 text-[11px] text-muted-foreground @[600px]/composer:inline"
		>
			{children}
		</span>
	);
}
