import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@superset/ui/command";
import { Check } from "lucide-react";
import { useState } from "react";
import {
	type ForkOption,
	forkMatchOptions,
} from "../../utils/forkMatchOptions";

const MAX_SHOWN = 100;

export function ForkOptionList({
	options,
	value,
	onToggle,
	onClear,
	isPending = false,
	error,
	onRetry,
}: {
	options: ForkOption[];
	value: string[];
	onToggle: (value: string) => void;
	onClear?: () => void;
	isPending?: boolean;
	error?: string;
	onRetry?: () => void;
}) {
	const { t } = useLingui();
	const [search, setSearch] = useState("");
	const [first] = useState(() => new Set(value));
	const matches = forkMatchOptions(options, search, first);
	const shown = matches.slice(0, MAX_SHOWN);
	return (
		<Command shouldFilter={false}>
			<CommandInput
				placeholder={t({ message: "Search..." })}
				value={search}
				onValueChange={setSearch}
			/>
			<CommandList className="max-h-64">
				{error && (
					<div className="space-y-2 p-3">
						<p role="alert" className="break-words text-xs text-destructive">
							{error}
						</p>
						{onRetry && (
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={onRetry}
							>
								<Trans>Retry</Trans>
							</Button>
						)}
					</div>
				)}
				{!error && (
					<CommandEmpty>
						{isPending ? <Trans>Loading...</Trans> : <Trans>No matches</Trans>}
					</CommandEmpty>
				)}
				{shown.length > 0 && (
					<CommandGroup>
						{shown.map((option) => {
							const chosen = value.includes(option.value);
							return (
								<CommandItem
									key={option.value}
									value={option.value}
									aria-checked={chosen}
									onSelect={() => onToggle(option.value)}
								>
									<span className="min-w-0 flex-1">
										<span className="block [overflow-wrap:anywhere]">
											{option.label}
										</span>
										{option.detail && (
											<span className="block break-all font-mono text-[11px] text-muted-foreground">
												{option.detail}
											</span>
										)}
									</span>
									{chosen && <Check className="size-4 shrink-0" aria-hidden />}
								</CommandItem>
							);
						})}
					</CommandGroup>
				)}
			</CommandList>
			{(matches.length > shown.length || (onClear && value.length > 0)) && (
				<div className="flex min-h-9 items-center justify-between gap-2 border-t px-3 py-1 text-xs text-muted-foreground">
					<span>
						{matches.length > shown.length && (
							<Trans>Type to see more options.</Trans>
						)}
					</span>
					{onClear && value.length > 0 && (
						<Button type="button" size="xs" variant="ghost" onClick={onClear}>
							<Trans>Clear</Trans>
						</Button>
					)}
				</div>
			)}
		</Command>
	);
}
