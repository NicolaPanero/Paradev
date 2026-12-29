import { Trans, useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Spinner } from "@superset/ui/spinner";
import { useRef, useState } from "react";
import { ClaudeSignInPanel } from "renderer/routes/_authenticated/components/CloudOnboardingModal/components/AgentAccountStep/components/ClaudeSignInPanel";
import { CommandTerminal } from "renderer/routes/_authenticated/components/CommandTerminal";
import {
	extractSetupToken,
	SETUP_TOKEN_COMMAND,
} from "renderer/routes/_authenticated/utils/extractSetupToken";
import { extractSignInUrl } from "renderer/routes/_authenticated/utils/extractSignInUrl";

/** Claude Code signs in with the browser, and makes a token for the bots. */
export function ForkClaudeBotDialog({
	account,
	onToken,
	onClose,
	Terminal = CommandTerminal,
}: {
	/** The name of the account to sign in to. */
	account: string;
	onToken: (token: string) => Promise<unknown>;
	onClose: () => void;
	Terminal?: typeof CommandTerminal;
}) {
	const { t } = useLingui();
	const output = useRef("");
	const [signInUrl, setSignInUrl] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const finish = async (code: number | null, screen: string) => {
		const token = code === 0 ? extractSetupToken(screen) : null;
		if (!token) return setError(t({ message: "No token found. Try again." }));
		setSaving(true);
		try {
			await onToken(token);
			onClose();
		} catch (cause) {
			setError(errorMessage(cause));
			setSaving(false);
		}
	};
	const tryAgain = () => {
		output.current = "";
		setSignInUrl(null);
		setError(null);
	};
	return (
		<Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>
						<Trans>Authorize Claude for protected bots</Trans>
					</DialogTitle>
					<DialogDescription>
						<Trans>
							Sign in to {account} in the browser. Claude makes a token for the
							bots, which is valid for one year. Your other sign-ins stay the
							same.
						</Trans>
					</DialogDescription>
				</DialogHeader>
				{error ? (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				) : saving ? (
					<p className="flex items-center gap-2 text-sm text-muted-foreground">
						<Spinner className="size-4" />
						<Trans>Saving…</Trans>
					</p>
				) : (
					<ClaudeSignInPanel
						agentLabel="Claude"
						signInUrl={signInUrl}
						onOpenSignInUrl={() =>
							signInUrl && window.open(signInUrl, "_blank")
						}
						terminal={
							<Terminal
								command={SETUP_TOKEN_COMMAND}
								onExit={(code, screen) => void finish(code, screen)}
								onOutput={(data) => {
									output.current += data;
									setSignInUrl(extractSignInUrl(output.current));
								}}
							/>
						}
					/>
				)}
				<DialogFooter>
					<Button
						type="button"
						variant="ghost"
						disabled={saving}
						onClick={onClose}
					>
						<Trans>Cancel</Trans>
					</Button>
					{error && (
						<Button type="button" onClick={tryAgain}>
							<Trans>Try again</Trans>
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
