import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkBotMemory as Memory } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Textarea } from "@superset/ui/textarea";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForkConnections } from "../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../utils/required";
import { useForkBotAction } from "../../../../hooks/useForkBotAction";

/** What the bot wrote down to remember. The user can read and correct it. */
export function ForkBotMemory({ id }: { id: string }) {
	const { t } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const cache = useQueryClient();
	const [edit, setEdit] = useState<{ text: string; from: Memory } | null>(null);
	const queryKey = ["fork-integrations", hostUrl, "bot-memory", id];
	const memory = useQuery({
		queryKey,
		queryFn: () => required(client).forkTasks.botMemory.query({ id }),
		enabled: !!client,
		refetchInterval: edit ? false : 15_000,
		retry: false,
		networkMode: "always",
	});
	const save = useForkBotAction(
		(api, input: { text: string; revision: string }) =>
			api.botSaveMemory.mutate({ id, ...input }),
		(saved: Memory) => {
			cache.setQueryData(queryKey, saved);
			setEdit(null);
		},
	);
	if (memory.error)
		return (
			<p role="alert" className="text-xs text-destructive">
				{memory.error.message}
			</p>
		);
	if (memory.isPending)
		return (
			<p className="text-xs text-muted-foreground">
				<Trans>Loading...</Trans>
			</p>
		);
	const saved = memory.data;
	if (!saved)
		return (
			<p className="text-sm text-muted-foreground">
				<Trans>It has no memory yet. It starts one when it first works.</Trans>
			</p>
		);
	const change = (text: string) => {
		const from = edit?.from ?? saved;
		setEdit(text === from.text ? null : { text, from });
	};
	const discard = () => {
		setEdit(null);
		save.reset();
		void memory.refetch();
	};
	return (
		<div className="space-y-2">
			<Textarea
				className="max-h-96 min-h-28 resize-y font-mono text-xs md:text-xs"
				aria-label={t({ message: "Memory", context: "What a bot remembers" })}
				value={edit?.text ?? saved.text}
				onChange={(event) => change(event.target.value)}
			/>
			<div className="flex flex-wrap items-center gap-2">
				<p className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
					{saved.path}
				</p>
				{edit && (
					<>
						<Button type="button" size="xs" variant="ghost" onClick={discard}>
							<Trans>Discard changes</Trans>
						</Button>
						<Button
							type="button"
							size="xs"
							disabled={save.isPending}
							onClick={() =>
								save.mutate({ text: edit.text, revision: edit.from.revision })
							}
						>
							<Trans>Save</Trans>
						</Button>
					</>
				)}
			</div>
			{save.error && (
				<p role="alert" className="text-xs text-destructive">
					{save.error.message}
				</p>
			)}
		</div>
	);
}
