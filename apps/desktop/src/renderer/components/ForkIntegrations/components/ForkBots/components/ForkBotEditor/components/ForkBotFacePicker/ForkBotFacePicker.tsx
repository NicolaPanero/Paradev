import { useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { cn } from "@superset/ui/utils";
import { useState } from "react";
import {
	FaceAvatar,
	faceFor,
} from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar/FaceAvatar";
import { FORK_BOT_FACES } from "../../../../utils/forkBotFaces";

/** The face of a bot, chosen from all the faces there are. */
export function ForkBotFacePicker({
	value,
	onChange,
}: {
	value: string;
	onChange: (face: string) => void;
}) {
	const { t } = useLingui();
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={t({ message: "Choose a face" })}
					className="rounded-2xl transition-opacity hover:opacity-80"
				>
					<FaceAvatar seed={value} size={64} />
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-auto p-2">
				<div className="grid grid-cols-6 gap-1.5">
					{FORK_BOT_FACES.map((face, index) => {
						const number = formatNumber(index + 1);
						const isChosen = faceFor(face) === faceFor(value);
						return (
							<button
								key={face}
								type="button"
								aria-label={t({ message: `Face ${number}` })}
								aria-pressed={isChosen}
								onClick={() => {
									onChange(face);
									setOpen(false);
								}}
								className={cn(
									"rounded-xl p-0.5 transition-colors hover:bg-accent",
									isChosen && "ring-2 ring-primary",
								)}
							>
								<FaceAvatar seed={face} size={36} />
							</button>
						);
					})}
				</div>
			</PopoverContent>
		</Popover>
	);
}
