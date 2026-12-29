import { Trans } from "@lingui/react/macro";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Loader2 } from "lucide-react";
import { useForkBot } from "../../hooks/useForkBot";
import { ForkBotDetail } from "../ForkBotDetail";

/** Reads one bot and keeps its page up to date. */
export function ForkBotPage({
	id,
	onEdit,
	onDeleted,
}: {
	id: string;
	onEdit: () => void;
	onDeleted: () => void;
}) {
	const { data, error } = useForkBot(id);
	if (data)
		return <ForkBotDetail bot={data} onEdit={onEdit} onDeleted={onDeleted} />;
	if (error)
		return (
			<p role="alert" className="text-sm text-destructive">
				{error.message}
			</p>
		);
	return (
		<p className="flex items-center gap-2 text-sm text-muted-foreground">
			<SpinningIcon icon={Loader2} className="size-4 animate-spin" />
			<Trans>Loading...</Trans>
		</p>
	);
}
