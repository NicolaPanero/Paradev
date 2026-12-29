import { LuWorkflow } from "react-icons/lu";

export function ForkUltracodeMark({ label }: { label: string }) {
	return (
		<span className="flex shrink-0 items-center text-highlight">
			<LuWorkflow aria-hidden="true" className="size-3.5" />
			<span className="sr-only">{label}</span>
		</span>
	);
}
