import { Trans } from "@lingui/react/macro";
import { formatList } from "@superset/i18n/format";

export function ForkFolderChangesNote({ folders }: { folders?: string[] }) {
	if (!folders?.length) return null;
	const names = formatList(folders);
	return (
		<p className="px-4 pb-2 text-muted-foreground text-xs">
			<Trans>
				Uncommitted changes in: {names}. They are saved in a Git ref of each
				folder before its worktree is removed.
			</Trans>
		</p>
	);
}
