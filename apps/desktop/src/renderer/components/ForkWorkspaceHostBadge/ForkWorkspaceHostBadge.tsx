import { useLingui } from "@lingui/react/macro";
import { HiOutlineServer } from "react-icons/hi2";
import { useForkPrivateHostOf } from "renderer/hooks/fork-private-host-label";

export function ForkWorkspaceHostBadge({ hostId }: { hostId: string }) {
	const { t } = useLingui();
	const host = useForkPrivateHostOf(hostId);
	if (!host) return null;
	const name = host.name;
	return (
		<span className="flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400">
			<HiOutlineServer className="size-3.5 shrink-0" />
			{host.online
				? t({ message: `Runs on the private host ${name}` })
				: t({ message: `Runs on the private host ${name} (offline)` })}
		</span>
	);
}
