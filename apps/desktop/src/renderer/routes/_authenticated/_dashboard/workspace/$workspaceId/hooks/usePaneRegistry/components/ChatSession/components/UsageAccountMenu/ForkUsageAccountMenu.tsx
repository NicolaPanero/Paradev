import { Trans, useLingui } from "@lingui/react/macro";
import { formatPercent } from "@superset/i18n/format";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { cn } from "@superset/ui/utils";
import { Check, ChevronDown, UserRound } from "lucide-react";
import type { ComponentProps } from "react";
import {
	MENU_PANEL_CLASS,
	MENU_ROW_CLASS,
	PILL_CHEVRON_CLASS,
	PILL_TRIGGER_CLASS,
} from "renderer/routes/_authenticated/components/AgentComposer/constants";
import { useForkAccountSwitcher } from "../../providers/ForkAccountSwitchProvider";
import { UsageAccountMenu } from "./UsageAccountMenu";

/**
 * The account menu of a chat that reached its limit. A fork chat remembers its
 * login, so picking one moves this chat and leaves the default alone.
 */
export function ForkUsageAccountMenu(
	props: ComponentProps<typeof UsageAccountMenu>,
) {
	const { t } = useLingui();
	const switcher = useForkAccountSwitcher();
	if (!switcher) return <UsageAccountMenu {...props} />;
	const { accounts, current, switching, onSwitch } = switcher;
	const name =
		accounts.find((account) => account.selection === current)?.name ??
		props.sessionAccount?.email;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					aria-label={t({ message: "Switch account" })}
					className={cn(PILL_TRIGGER_CLASS, "group max-w-56")}
					disabled={switching}
					title={name}
					type="button"
				>
					<UserRound className="size-3.5 shrink-0" />
					<span className="truncate">{name ?? <Trans>Account</Trans>}</span>
					<ChevronDown className={PILL_CHEVRON_CLASS} />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align={props.align ?? "end"}
				className={cn(MENU_PANEL_CLASS, "w-[280px] p-1")}
				side="top"
			>
				<DropdownMenuLabel className="px-2 py-1.5 font-normal text-[11px] text-muted-foreground">
					<Trans>Continue this chat on another login</Trans>
				</DropdownMenuLabel>
				{accounts.map((account) => {
					const isCurrent = account.selection === current;
					return (
						<DropdownMenuItem
							className={cn(MENU_ROW_CLASS, "h-auto items-center py-1.5")}
							disabled={isCurrent || switching || !props.onSwitch}
							key={account.selection ?? "cli"}
							onSelect={() =>
								void onSwitch(account.selection, { continueTask: true })
							}
						>
							<span className="flex size-3.5 shrink-0 items-center justify-center">
								{isCurrent && <Check className="size-3.5" />}
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate">{account.name}</span>
								<span className="block truncate text-[11px] text-muted-foreground">
									{[
										account.plan,
										account.usage
											? t({
													message: `${account.usage.label} · ${formatPercent(Math.min(account.usage.usedPercent, 100) / 100)} used`,
												})
											: undefined,
									]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</span>
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
