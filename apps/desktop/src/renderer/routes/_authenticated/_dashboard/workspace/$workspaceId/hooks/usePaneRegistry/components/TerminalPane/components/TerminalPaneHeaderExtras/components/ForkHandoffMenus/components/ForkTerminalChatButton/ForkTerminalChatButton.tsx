import { useLingui } from "@lingui/react/macro";
import { acpHarnessForPreset } from "@superset/chat/core";
import {
	canResumeTerminalChat,
	type ForkChatSource,
	type ForkTerminalBinding,
	forkChatSource,
} from "@superset/shared/fork-terminal-chat";
import { useState } from "react";

export function ForkTerminalChatButton({
	binding,
	automatic = false,
	onSwitch,
}: {
	binding?: ForkTerminalBinding;
	automatic?: boolean;
	onSwitch: (source: ForkChatSource) => Promise<void>;
}) {
	const { t } = useLingui();
	const [pending, setPending] = useState(false);
	if (
		!binding ||
		binding.endedAt != null ||
		binding.chatSessionId ||
		!acpHarnessForPreset(binding.agentId)
	)
		return null;

	const source = forkChatSource(binding);
	const ready = source && canResumeTerminalChat(binding, source);
	if (automatic && ready) return null;
	const what = t({ message: "Chat" });
	const reason = !source
		? t({ message: "Nothing to open yet. Send a message first." })
		: !ready
			? t({ message: "Wait for the agent to finish before handing off." })
			: undefined;
	return (
		<button
			type="button"
			className="rounded px-1.5 py-0.5 font-medium text-[10px] uppercase tracking-wide text-muted-foreground enabled:hover:bg-secondary enabled:hover:text-foreground disabled:opacity-50"
			disabled={!ready || pending}
			aria-busy={pending}
			title={reason}
			aria-description={reason}
			onClick={async () => {
				if (!source || !ready || pending) return;
				setPending(true);
				try {
					await onSwitch(source);
				} finally {
					setPending(false);
				}
			}}
		>
			{pending ? t({ message: `Opening ${what}` }) : what}
		</button>
	);
}
