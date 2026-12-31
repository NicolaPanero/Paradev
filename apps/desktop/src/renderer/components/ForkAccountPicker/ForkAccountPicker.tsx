import { Trans, useLingui } from "@lingui/react/macro";
import { accountQuotaRings } from "@superset/shared/fork-account-usage";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";
import { LuChevronDown } from "react-icons/lu";
import { ForkComposerLabel } from "renderer/components/ForkComposerLabel";
import { useForkMenuDialog } from "renderer/hooks/useForkMenuDialog";
import { forkAccountLabel } from "renderer/lib/fork-account-label";
import { ForkAccountAvatar } from "./components/ForkAccountAvatar";
import { ForkAccountDialogs } from "./components/ForkAccountDialogs";
import { ForkAccountMenuItems } from "./components/ForkAccountMenuItems";
import { useForkAccountChoices } from "./useForkAccountChoices";
import type { useForkCreationAccount } from "./useForkCreationAccount";

export function ForkAccountPicker({
	account,
	provider,
	model,
	compact = false,
	extraItems,
	hidden,
	disabled = false,
}: {
	account: ReturnType<typeof useForkCreationAccount> & { activeEmail?: string };
	provider: string | null;
	model?: string;
	compact?: boolean;
	extraItems?:
		| ReactNode
		| ((afterClose: (action: () => void) => void) => ReactNode);
	hidden?: string | null;
	disabled?: boolean;
}) {
	const { t } = useLingui();
	const menuDialog = useForkMenuDialog();
	const { selected } = useForkAccountChoices(account, provider, model, hidden);
	if (!account.enabled) return null;
	const currentLabel =
		account.activeEmail ??
		(compact && account.selection === null
			? t({ message: "CLI login" })
			: undefined);
	const label = account.forcedApi
		? t({ message: "API billing" })
		: selected
			? forkAccountLabel(selected.option, selected.usage?.email)
			: (currentLabel ?? t({ message: "Choose an account" }));
	const rings = accountQuotaRings(selected?.usage, model);
	return (
		<>
			<DropdownMenu
				modal={false}
				open={account.pickerOpen}
				onOpenChange={(open) => {
					account.setPickerOpen(open);
				}}
			>
				{compact ? (
					<DropdownMenuTrigger
						data-fork-account-picker
						aria-label={label}
						title={label}
						disabled={disabled || !account.available || account.forcedApi}
						className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-1 outline-none transition-colors hover:bg-foreground/[0.07] focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent data-[state=open]:bg-foreground/[0.07]"
					>
						<ForkAccountAvatar
							label={
								selected || currentLabel || account.forcedApi ? label : null
							}
							{...rings}
						/>
						<ForkComposerLabel>
							<Trans>Account</Trans>
						</ForkComposerLabel>
					</DropdownMenuTrigger>
				) : (
					<DropdownMenuTrigger
						data-fork-account-picker
						disabled={disabled || !account.available || account.forcedApi}
						className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
					>
						<ForkAccountAvatar label={selected ? label : null} {...rings} />
						<span
							className={cn("truncate", !selected && "text-muted-foreground")}
						>
							{label}
						</span>
						<span className="ml-auto flex shrink-0 items-center gap-2">
							<LuChevronDown className="size-4 text-muted-foreground" />
						</span>
					</DropdownMenuTrigger>
				)}
				{account.pickerOpen && (
					<DropdownMenuContent
						className={cn(
							"w-80 max-w-[calc(100vw-32px)] max-h-[min(60vh,var(--radix-dropdown-menu-content-available-height))] overflow-x-hidden overflow-y-auto",
							!compact && "min-w-(--radix-dropdown-menu-trigger-width)",
						)}
						align="start"
						collisionPadding={8}
						onCloseAutoFocus={menuDialog.onCloseAutoFocus}
					>
						<ForkAccountMenuItems
							activeLabel={compact && !selected ? currentLabel : undefined}
							account={account}
							provider={provider}
							model={model}
							afterClose={menuDialog.afterClose}
							extraItems={
								typeof extraItems === "function"
									? extraItems(menuDialog.afterClose)
									: extraItems
							}
							hidden={hidden}
						/>
					</DropdownMenuContent>
				)}
			</DropdownMenu>
			<ForkAccountDialogs account={account} provider={provider} />
		</>
	);
}
