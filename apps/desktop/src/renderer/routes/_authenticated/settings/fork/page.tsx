import { createFileRoute, useLocation } from "@tanstack/react-router";
import { ForkSettings } from "./components/ForkSettings";

export const Route = createFileRoute("/_authenticated/settings/fork/")({
	component: ForkSettingsPage,
});

function ForkSettingsPage() {
	const part = useLocation({ select: (location) => location.hash });
	return <ForkSettings part={part} />;
}
