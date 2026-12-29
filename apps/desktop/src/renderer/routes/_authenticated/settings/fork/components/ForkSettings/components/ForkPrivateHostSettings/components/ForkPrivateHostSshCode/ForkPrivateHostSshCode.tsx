import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { sshTargetFromUrl } from "./sshTargetFromUrl";

export function ForkPrivateHostSshCode({
	url,
	onCode,
}: {
	url: string;
	onCode: (code: string) => void;
}) {
	const { t } = useLingui();
	const [target, setTarget] = useState<string | null>(null);
	const request = electronTrpc.forkPrivateHost.pairingCodeOverSsh.useMutation({
		onSuccess: onCode,
	});
	const value = target ?? sshTargetFromUrl(url);

	return (
		<div className="space-y-1">
			<div className="flex items-center gap-2">
				<Input
					aria-label={t({ message: "SSH host" })}
					placeholder={t({ message: "SSH host, for example user@host" })}
					value={value}
					onChange={(event) => setTarget(event.target.value)}
				/>
				<Button
					type="button"
					variant="outline"
					disabled={!value.trim() || request.isPending}
					onClick={() => request.mutate({ target: value.trim() })}
				>
					{request.isPending ? (
						<Trans>Requesting…</Trans>
					) : (
						<Trans>Get code over SSH</Trans>
					)}
				</Button>
			</div>
			<p
				role={request.error ? "alert" : undefined}
				className={
					request.error
						? "text-xs text-destructive"
						: "text-xs text-muted-foreground"
				}
			>
				{request.error ? (
					<Trans>
						Could not get a code. Check that ssh to this host works from a
						terminal without a password prompt.
					</Trans>
				) : request.isSuccess ? (
					<Trans>Code added. It works once for five minutes.</Trans>
				) : (
					<Trans>
						Runs the pairing command on the host with your SSH keys, then fills
						in the code.
					</Trans>
				)}
			</p>
		</div>
	);
}
