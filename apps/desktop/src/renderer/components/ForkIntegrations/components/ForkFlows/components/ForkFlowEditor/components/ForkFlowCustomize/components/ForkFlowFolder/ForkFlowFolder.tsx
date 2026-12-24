import { Trans } from "@lingui/react/macro";
import { FORK_AUTOMATION_TAG } from "@superset/shared/fork-integrations";
import { Input } from "@superset/ui/input";
import { useId, useState } from "react";
import { ForkField } from "../../../ForkField";
import { forkFolderTags, forkFolderText } from "./utils/forkFolderTags";

/** The sidebar folder where the new workspaces go. */
export function ForkFlowFolder({
	value,
	onChange,
	names,
	known,
}: {
	/** Null while the user did not choose: the folder is then the common one. */
	value: string[] | null;
	onChange: (tags: string[]) => void;
	names: ReadonlyMap<string, string>;
	known: string[];
}) {
	const id = useId();
	const [text, setText] = useState<string | null>(null);
	return (
		<ForkField
			id={id}
			label={<Trans>Folder</Trans>}
			hint={
				<Trans>
					Its workspaces go in this folder of the sidebar. Leave it empty to
					keep them out of folders.
				</Trans>
			}
		>
			<Input
				id={id}
				list={`${id}-known`}
				value={text ?? forkFolderText(value ?? [FORK_AUTOMATION_TAG], names)}
				onChange={(event) => {
					setText(event.target.value);
					onChange(forkFolderTags(event.target.value, names));
				}}
				onBlur={() => setText(null)}
			/>
			<datalist id={`${id}-known`}>
				{[...new Set(known)].map((tag) => (
					<option key={tag} value={names.get(tag) ?? tag} />
				))}
			</datalist>
		</ForkField>
	);
}
