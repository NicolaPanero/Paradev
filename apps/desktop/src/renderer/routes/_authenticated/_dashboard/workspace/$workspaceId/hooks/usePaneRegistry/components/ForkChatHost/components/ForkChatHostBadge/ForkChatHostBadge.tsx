import { useLingui } from "@lingui/react/macro";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { HiOutlineServer } from "react-icons/hi2";

export function ForkChatHostBadge({
	name,
	online,
}: {
	name: string;
	online: boolean;
}) {
	const { t } = useLingui();
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span
					data-fork-chat-host
					className="flex shrink-0 cursor-default items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-xs text-sky-600 dark:text-sky-400"
				>
					<HiOutlineServer className="size-3.5 shrink-0" />
					<span className="sr-only @min-[360px]/pane-header:not-sr-only">
						{t({ message: `On ${name}` })}
					</span>
				</span>
			</TooltipTrigger>
			<TooltipContent side="bottom" className="max-w-72">
				<p>
					{t({
						message: `This chat runs on the private host ${name}, not on this computer.`,
					})}
				</p>
				{!online && (
					<p className="opacity-70">
						{t({ message: "The private host is offline." })}
					</p>
				)}
			</TooltipContent>
		</Tooltip>
	);
}
