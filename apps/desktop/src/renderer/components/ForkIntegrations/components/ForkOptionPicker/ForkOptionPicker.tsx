import { Button } from "@superset/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { ChevronsUpDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ForkOptionList } from "./components/ForkOptionList";
import type { ForkOption } from "./utils/forkMatchOptions";

/** A choice from a list that can be too long for a menu. */
export function ForkOptionPicker({
	id,
	options,
	value,
	onChange,
	multiple = false,
	placeholder,
	isPending,
	error,
	onRetry,
}: {
	id: string;
	options: ForkOption[];
	/** A chosen value that is not in `options` stays visible. */
	value: string[];
	onChange: (value: string[]) => void;
	multiple?: boolean;
	placeholder: ReactNode;
	isPending?: boolean;
	error?: string;
	onRetry?: () => void;
}) {
	const [open, setOpen] = useState(false);
	const known = new Map(options.map((option) => [option.value, option.label]));
	const all = [
		...value
			.filter((chosen) => !known.has(chosen))
			.map((chosen) => ({ value: chosen, label: chosen })),
		...options,
	];
	const labels = value.map((chosen) => known.get(chosen) ?? chosen).join(", ");
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					id={id}
					type="button"
					variant="outline"
					role="combobox"
					aria-expanded={open}
					className="w-full min-w-0 justify-between gap-2 bg-background px-2 font-normal dark:bg-background dark:hover:bg-accent"
				>
					<span className="min-w-0 truncate" title={labels || undefined}>
						{labels || (
							<span className="text-muted-foreground">{placeholder}</span>
						)}
					</span>
					<span className="flex shrink-0 items-center gap-1.5">
						{value.length > 1 && (
							<span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">
								{value.length}
							</span>
						)}
						<ChevronsUpDown
							className="size-3.5 text-muted-foreground"
							aria-hidden
						/>
					</span>
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[calc(100vw-2rem)] p-0"
			>
				<ForkOptionList
					options={all}
					value={value}
					onToggle={(chosen) => {
						if (!multiple) {
							onChange([chosen]);
							setOpen(false);
						} else if (value.includes(chosen))
							onChange(value.filter((entry) => entry !== chosen));
						else onChange([...value, chosen]);
					}}
					onClear={multiple ? () => onChange([]) : undefined}
					isPending={isPending}
					error={error}
					onRetry={onRetry}
				/>
			</PopoverContent>
		</Popover>
	);
}
