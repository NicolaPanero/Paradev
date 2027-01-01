import { Input } from "@superset/ui/input";
import type { ComponentProps } from "react";

/** A clock time, as HH:MM. Empty while the user types it. */
export function ForkTimeInput({
	onChange,
	...props
}: Omit<ComponentProps<typeof Input>, "type" | "className" | "onChange"> & {
	value: string;
	onChange: (time: string) => void;
}) {
	return (
		<Input
			{...props}
			type="time"
			className="w-32 dark:[&::-webkit-calendar-picker-indicator]:invert"
			onChange={(event) => onChange(event.target.value)}
		/>
	);
}
