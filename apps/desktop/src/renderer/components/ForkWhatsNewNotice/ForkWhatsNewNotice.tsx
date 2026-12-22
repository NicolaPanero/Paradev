import { useLingui } from "@lingui/react/macro";
import type { DesktopNotice } from "@superset/shared/desktop-notices";
import { useState } from "react";
import { NoticeDialog } from "renderer/components/DesktopNotices/components/NoticeDialog";

export const FORK_WHATS_NEW_ID = "paradev-reliable-chats-1";
export const FORK_WHATS_NEW_STORAGE_KEY = "superset-fork-whats-new";
export const FORK_WHATS_NEW_DISMISSED = "fork-whats-new-dismissed";
const FORK_GUIDE_URL =
	"https://github.com/NicolaPanero/Paradev/blob/fork/main/FORK.md";

interface ForkWhatsNewStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

export function hasSeenForkWhatsNew(storage: ForkWhatsNewStorage): boolean {
	return storage.getItem(FORK_WHATS_NEW_STORAGE_KEY) === FORK_WHATS_NEW_ID;
}

export function markForkWhatsNewSeen(storage: ForkWhatsNewStorage): void {
	storage.setItem(FORK_WHATS_NEW_STORAGE_KEY, FORK_WHATS_NEW_ID);
}

/**
 * One fixed-size localStorage value. Dismissing replaces the previous release
 * note id; removing this feature must move the key to DEAD_KEYS.
 */
export function ForkWhatsNewNotice() {
	const { t } = useLingui();
	const [seen, setSeen] = useState(() => hasSeenForkWhatsNew(localStorage));
	if (seen) return null;
	const highlights = [
		t({
			message:
				"Background chats over the limit: only idle ones stop, and you can reopen them.",
		}),
		t({
			message:
				"Find a chat reaches older chats and names the accounts it couldn't read.",
		}),
		t({
			message:
				"Switching with a summary keeps the current chat open until the new one runs.",
		}),
		t({
			message:
				"Deleting a workspace names the extra folders with uncommitted changes and saves them.",
		}),
		t({
			message:
				"Fork Settings shows the versions of the private host and its agents.",
		}),
	];
	const notice: DesktopNotice = {
		id: `fork-whats-new:${FORK_WHATS_NEW_ID}`,
		severity: "info",
		trigger: "post-update",
		body: [
			`### ${t({ message: "What's new in Paradev++" })}`,
			highlights.map((line) => `- ${line}`).join("\n"),
			t({
				message:
					"This window shows again only when there are new important features.",
			}),
		].join("\n\n"),
		cta: {
			label: t({ message: "Open the guide" }),
			action: "open-url",
			url: FORK_GUIDE_URL,
		},
		dismissible: true,
	};
	const dismiss = () => {
		markForkWhatsNewSeen(localStorage);
		setSeen(true);
		window.dispatchEvent(new Event(FORK_WHATS_NEW_DISMISSED));
	};
	return <NoticeDialog notice={notice} onDismiss={dismiss} />;
}
