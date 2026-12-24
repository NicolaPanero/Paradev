import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { type ReactNode, useEffect, useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import type { SwitchSignInTarget } from "../../ForkAddAccountDialog";

export function ForkRemoteCodexLogin({
	hostUrl,
	target,
	ready,
	children,
}: {
	hostUrl: string | null;
	target: SwitchSignInTarget | null;
	ready: boolean;
	children: ReactNode;
}) {
	const selection =
		target?.agent === "codex" && target.credentialKind === "subscription"
			? target.selection
			: null;
	const { data: host } = electronTrpc.forkPrivateHost.status.useQuery(
		undefined,
		{ enabled: !!selection, staleTime: 10000 },
	);
	const { mutateAsync: start } =
		electronTrpc.forkPrivateHost.reconnectCodex.useMutation({ retry: false });
	const { mutate: cancel } =
		electronTrpc.forkPrivateHost.cancelCodex.useMutation();

	const [failed, setFailed] = useState(false);
	const paired = host?.url === hostUrl;
	useEffect(() => {
		if (!paired || !selection || !hostUrl || !ready || failed) return;
		const id = crypto.randomUUID();
		let active = true;
		const timer = setTimeout(() => {
			void start({ hostUrl, selection, id }).catch(() => {
				if (active) setFailed(true);
			});
		}, 0);
		return () => {
			active = false;
			clearTimeout(timer);
			cancel({ id });
		};
	}, [paired, selection, hostUrl, ready, failed, start, cancel]);
	if (!paired || !selection) return children;
	if (!ready) return children;
	if (!failed)
		return (
			<p className="text-sm">
				<Trans>Continue in browser</Trans>
			</p>
		);
	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<p role="alert" className="text-sm text-destructive">
					<Trans>Sign-in failed</Trans>
				</p>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() => {
						setFailed(false);
					}}
				>
					<Trans>Try again</Trans>
				</Button>
			</div>
			{children}
		</div>
	);
}
