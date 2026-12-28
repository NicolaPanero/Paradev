import { type ReactNode, useState } from "react";
import { PreviewHoverCard } from "../PreviewHoverCard";

/** Shows only the address: a preview would send it to the site before a click. */
export function ForkAddressCard({
	children,
	url,
}: {
	children: ReactNode;
	url: string;
}) {
	const [open, setOpen] = useState(false);
	return (
		<PreviewHoverCard
			load={{ status: "unavailable" }}
			onOpenChange={setOpen}
			open={open}
			url={url}
		>
			{children}
		</PreviewHoverCard>
	);
}
