import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkBotQuestion as Question } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useState } from "react";
import { ForkRelativeTime } from "../../../../../ForkRelativeTime";
import { useForkBotAction } from "../../../../hooks/useForkBotAction";

/** Something that only the user can decide, with the answers the bot proposes. */
export function ForkBotQuestion({ question }: { question: Question }) {
	const { t } = useLingui();
	const [own, setOwn] = useState("");
	const answer = useForkBotAction((api, text: string | null) =>
		api.botAnswer.mutate({ questionId: question.id, answer: text }),
	);
	const label = t({ message: "Your answer" });
	return (
		<article className="min-w-0 space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
			<div className="flex items-start gap-3">
				<p className="min-w-0 flex-1 whitespace-pre-wrap text-sm font-medium [overflow-wrap:anywhere]">
					{question.question}
				</p>
				<span className="text-xs text-muted-foreground">
					<ForkRelativeTime
						value={new Date(question.createdAt).toISOString()}
					/>
				</span>
			</div>
			{question.options.length > 0 && (
				<div className="flex flex-wrap gap-2">
					{question.options.map((option) => (
						<Button
							key={option}
							type="button"
							size="sm"
							variant="outline"
							className="h-auto min-h-8 whitespace-normal text-left"
							disabled={answer.isPending}
							onClick={() => answer.mutate(option)}
						>
							{option}
						</Button>
					))}
				</div>
			)}
			<form
				className="flex flex-wrap items-center gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					if (own.trim()) answer.mutate(own.trim());
				}}
			>
				<Input
					className="min-w-40 flex-1"
					aria-label={label}
					placeholder={label}
					value={own}
					onChange={(event) => setOwn(event.target.value)}
				/>
				<Button
					type="submit"
					size="sm"
					disabled={!own.trim() || answer.isPending}
				>
					<Trans>Send the answer</Trans>
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					disabled={answer.isPending}
					onClick={() => answer.mutate(null)}
				>
					<Trans>Close without an answer</Trans>
				</Button>
			</form>
			{answer.error && (
				<p role="alert" className="text-xs text-destructive">
					{answer.error.message}
				</p>
			)}
		</article>
	);
}
