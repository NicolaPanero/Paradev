import { useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	type ForkSettingsPart,
	showForkSettingsPart,
} from "../../utils/forkSettingsPart";

export function ForkSettingsIndex() {
	const { t } = useLingui();
	const parts: { part: ForkSettingsPart; title: string }[] = [
		{ part: "interface", title: t({ message: "Interface" }) },
		{ part: "storage", title: t({ message: "Storage" }) },
		{ part: "agent-updates", title: t({ message: "Agent updates" }) },
		{ part: "connections", title: t({ message: "Connections" }) },
		{ part: "mcp-servers", title: t({ message: "MCP servers" }) },
	];
	return (
		<nav
			aria-label={t({ message: "On this page" })}
			className="flex flex-wrap gap-2"
		>
			{parts.map(({ part, title }) => (
				<Button
					key={part}
					variant="outline"
					size="sm"
					className="h-7 rounded-full px-3 text-xs"
					onClick={() => showForkSettingsPart(part)}
				>
					{title}
				</Button>
			))}
		</nav>
	);
}
