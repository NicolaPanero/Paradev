import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Textarea } from "@superset/ui/textarea";
import { type KeyboardEvent, useState } from "react";
import { useForkBotAction } from "../../../../hooks/useForkBotAction";

/** Writes to a bot. A message wakes it at once, also when it is paused. */
export function ForkBotComposer({ id, name }: { id: string; name: string }) {
	const { t } = useLingui();
	const [text, setText] = useState("");
	const send = useForkBotAction(
		(api, message: string) => api.botMessage.mutate({ id, text: message }),
		() => setText(""),
	);
	const submit = () => {
		if (text.trim() && !send.isPending) send.mutate(text.trim());
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (
			event.key !== "Enter" ||
			event.shiftKey ||
			event.nativeEvent.isComposing
		)
			return;
		event.preventDefault();
		submit();
	};
	const label = t({ message: `Write to ${name}` });
	return (
		<form
			className="space-y-2"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<div className="flex items-end gap-2">
				<Textarea
					className="max-h-60 min-h-9 resize-none py-1.5"
					aria-label={label}
					placeholder={label}
					maxLength={20_000}
					value={text}
					onChange={(event) => setText(event.target.value)}
					onKeyDown={onKeyDown}
				/>
				<Button type="submit" disabled={!text.trim() || send.isPending}>
					<Trans>Send</Trans>
				</Button>
			</div>
			{send.error && (
				<p role="alert" className="text-xs text-destructive">
					{send.error.message}
				</p>
			)}
		</form>
	);
}
