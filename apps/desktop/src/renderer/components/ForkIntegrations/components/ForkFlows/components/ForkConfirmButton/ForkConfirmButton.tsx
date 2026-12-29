import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { type ComponentProps, type ReactNode, useState } from "react";

/** A button for an action that cannot be undone: it asks once more. */
export function ForkConfirmButton({
	question,
	confirm,
	confirmVariant = "destructive",
	onConfirm,
	details,
	children,
	...button
}: {
	question: ReactNode;
	confirm: ReactNode;
	confirmVariant?: ComponentProps<typeof Button>["variant"];
	onConfirm: () => void;
	/** What the user can still choose before the action. */
	details?: ReactNode;
} & Omit<ComponentProps<typeof Button>, "onClick">) {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button type="button" {...button}>
					{children}
				</Button>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-72 space-y-3 p-3">
				<p className="text-sm">{question}</p>
				{details}
				<div className="flex justify-end gap-2">
					<Button
						type="button"
						size="sm"
						variant="ghost"
						onClick={() => setOpen(false)}
					>
						<Trans>Cancel</Trans>
					</Button>
					<Button
						type="button"
						size="sm"
						variant={confirmVariant}
						onClick={() => {
							setOpen(false);
							onConfirm();
						}}
					>
						{confirm}
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
