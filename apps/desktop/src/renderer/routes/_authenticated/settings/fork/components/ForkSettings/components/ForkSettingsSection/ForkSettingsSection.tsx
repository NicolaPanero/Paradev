import type { ReactNode } from "react";
import {
	type ForkSettingsPart,
	forkSettingsPartId,
} from "../../utils/forkSettingsPart";

export function ForkSettingsSection({
	part,
	children,
}: {
	part: ForkSettingsPart;
	children: ReactNode;
}) {
	return (
		<div
			id={forkSettingsPartId(part)}
			tabIndex={-1}
			className="scroll-mt-6 outline-none"
		>
			{children}
		</div>
	);
}
