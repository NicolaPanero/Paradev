import type { ReactNode } from "react";

/** The name under an icon of the left rail. The button already has it for screen readers. */
export function ForkRailName({ children }: { children: ReactNode }) {
	return (
		<span
			aria-hidden
			className="-translate-x-1/2 absolute top-full left-1/2 w-16 truncate text-center text-[10px] leading-3.5"
		>
			{children}
		</span>
	);
}
