import { Trans, useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useState } from "react";
import type { useForkCreationAccount } from "renderer/components/ForkAccountPicker";
import { forkAccountLabel } from "renderer/lib/fork-account-label";
import { useForkConnections } from "../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../utils/required";
import { useForkBotAction } from "../../../../../ForkBots/hooks/useForkBotAction";
import { ForkClaudeBotDialog } from "./components/ForkClaudeBotDialog";

/**
 * A browser sign-in of Claude is for its official client only. So the user
 * authorizes an account for the protected bots once, and then only chooses it.
 */
export function ForkClaudeBotAccess({
	account,
	Terminal,
}: {
	account: ReturnType<typeof useForkCreationAccount>;
	Terminal?: ComponentProps<typeof ForkClaudeBotDialog>["Terminal"];
}) {
	const { t } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const [asking, setAsking] = useState(false);
	const { selection } = account;
	const chosen = selection ?? null;
	const email = account.quota.data?.find(
		(row) => row.agent === "claude" && row.selection === chosen,
	)?.email;
	const option = account.options.data?.find((row) => row.selection === chosen);
	const usesAccount =
		account.available && !account.forcedApi && selection !== undefined;
	const access = useQuery({
		queryKey: ["fork-integrations", hostUrl, "bots", "claude-access", chosen],
		queryFn: () =>
			required(client).forkTasks.botClaudeAccess.query({ account: chosen }),
		enabled: usesAccount && !!client,
		networkMode: "always",
		retry: false,
	});
	const allow = useForkBotAction((api, token: string) =>
		api.botAllowClaude.mutate({ account: chosen, token }),
	);
	const forget = useForkBotAction((api) =>
		api.botForgetClaude.mutate({ account: chosen }),
	);
	const state = access.data?.state;
	const error = access.error ?? forget.error;
	if (!usesAccount || (!error && (!state || state === "token"))) return null;
	const ask = (label: ReactNode) => (
		<Button
			type="button"
			size="sm"
			variant="outline"
			onClick={() => setAsking(true)}
		>
			{label}
		</Button>
	);
	return (
		<div
			className={cn(
				"col-span-2 flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs leading-relaxed",
				state !== "allowed" && "border-warning/40 bg-warning/5",
			)}
		>
			<p className="min-w-60 flex-1">
				{state === "allowed" ? (
					<Trans>Protected bots can use this Claude account.</Trans>
				) : state === "needed" ? (
					<Trans>
						Authorize this Claude account for protected bots, only once. Your
						browser opens and you sign in to the same account.
					</Trans>
				) : state === "api_key" ? (
					<Trans>
						Protected bots cannot use a Claude account with API billing. Choose
						another account, or set ANTHROPIC_API_KEY for the agent.
					</Trans>
				) : state === "signed_out" ? (
					<Trans>
						This Claude account is signed out. Sign in, or choose another
						account.
					</Trans>
				) : null}
				{error && (
					<span role="alert" className="block text-destructive">
						{errorMessage(error)}
					</span>
				)}
			</p>
			{state === "needed" && ask(<Trans>Authorize</Trans>)}
			{state === "allowed" && (
				<>
					{ask(<Trans>Authorize again</Trans>)}
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={forget.isPending}
						onClick={() => forget.mutate()}
					>
						<Trans>Remove authorization</Trans>
					</Button>
				</>
			)}
			{asking && (
				<ForkClaudeBotDialog
					account={
						email ??
						(option ? forkAccountLabel(option) : t({ message: "CLI login" }))
					}
					onToken={allow.mutateAsync}
					onClose={() => setAsking(false)}
					Terminal={Terminal}
				/>
			)}
		</div>
	);
}
