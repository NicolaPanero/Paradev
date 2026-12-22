import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { ForkPrivateHostAccountsLink } from "./components/ForkPrivateHostAccountsLink";
import { ForkPrivateHostSshCode } from "./components/ForkPrivateHostSshCode";
import { ForkPrivateHostVersions } from "./components/ForkPrivateHostVersions";
import { privateHostInput } from "./privateHostInput";

export function ForkPrivateHostSettings() {
	const { t } = useLingui();
	const [url, setUrl] = useState("");
	const [code, setCode] = useState("");
	const [invalid, setInvalid] = useState<string | null>(null);
	const utils = electronTrpc.useUtils();
	const status = electronTrpc.forkPrivateHost.status.useQuery();
	const configure = electronTrpc.forkPrivateHost.configure.useMutation({
		onSuccess: async () => {
			setCode("");
			await utils.forkPrivateHost.status.invalidate();
		},
	});
	const host = status.data;
	const error =
		invalid ??
		(configure.error || status.error
			? t({
					message:
						"Could not connect. Check the address and create a new pairing code.",
				})
			: null);

	return (
		<form
			className="space-y-3 rounded-lg border px-5 py-4"
			onSubmit={(event) => {
				event.preventDefault();
				const input = privateHostInput(url, code);
				if ("error" in input) {
					setInvalid(
						input.error === "url"
							? t({ message: "Enter an HTTPS address that ends in .ts.net." })
							: t({ message: "Enter the full pairing code from the host." }),
					);
					return;
				}
				setInvalid(null);
				configure.mutate(input);
			}}
		>
			<div className="space-y-1">
				<Label htmlFor="fork-private-host-url">
					<Trans>Private development host</Trans>
				</Label>
				<p className="text-xs text-muted-foreground">
					<Trans>
						Enter the host's HTTPS address and a pairing code from the host.
					</Trans>
				</p>
			</div>
			{host ? (
				<div className="flex items-center justify-between gap-4">
					<output className="text-sm">
						{host.url}{" "}
						<span className="text-muted-foreground">
							{host.online ? <Trans>Connected</Trans> : <Trans>Offline</Trans>}
						</span>
					</output>
					<div className="flex items-center gap-2">
						{host.online && (
							<ForkPrivateHostAccountsLink hostId={host.organizationId} />
						)}
						<Button
							variant="outline"
							type="button"
							disabled={configure.isPending}
							onClick={() => configure.mutate(null)}
						>
							<Trans>Disconnect</Trans>
						</Button>
					</div>
				</div>
			) : (
				<>
					<div className="flex items-center gap-2">
						<Input
							id="fork-private-host-url"
							type="url"
							required
							placeholder="https://host.tailnet.ts.net"
							value={url}
							onChange={(event) => setUrl(event.target.value)}
						/>
						<Input
							aria-label={t({ message: "Pairing code" })}
							placeholder={t({ message: "Pairing code" })}
							type="password"
							autoComplete="off"
							required
							value={code}
							onChange={(event) => setCode(event.target.value)}
						/>
						<Button
							type="submit"
							disabled={!url.trim() || !code.trim() || configure.isPending}
						>
							<Trans>Connect</Trans>
						</Button>
					</div>
					<ForkPrivateHostSshCode url={url} onCode={setCode} />
				</>
			)}
			{host?.online && (
				<ForkPrivateHostVersions
					url={host.url}
					release={host.release}
					agents={host.agents}
				/>
			)}
			{error && (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			)}
		</form>
	);
}
