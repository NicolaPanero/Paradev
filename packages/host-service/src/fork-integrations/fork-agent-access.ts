import {
	FORK_PROVIDER_DEFINITIONS,
	type ForkConnection,
	type ForkProviderId,
	forkOpenToAgents,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { HostServiceContext } from "../types";
import { forkServices } from "./fork-services";

const SETTINGS = "Settings > Fork Settings > Connections";

export function forkIsOpenToAgents(
	ctx: HostServiceContext,
	connectionId: string,
): boolean {
	const account = forkServices(ctx).store.get(connectionId)?.connection;
	return !!account?.enabled && forkOpenToAgents(account);
}

/** The accounts of a service that the user opened to agents. */
export function forkAccountsForAgents(
	ctx: HostServiceContext,
	provider: ForkProviderId,
): ForkConnection[] {
	const { name } = FORK_PROVIDER_DEFINITIONS[provider];
	const accounts = forkServices(ctx)
		.store.list()
		.filter((account) => account.provider === provider && account.enabled);
	if (!accounts.length)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: `${name} is not connected. The user can connect it in ${SETTINGS}.`,
		});
	const open = accounts.filter(forkOpenToAgents);
	if (!open.length)
		throw new TRPCError({
			code: "FORBIDDEN",
			message: `Agents cannot use ${name} on this computer. The user can turn on "Let agents use ${name}" in ${SETTINGS}.`,
		});
	return open;
}
