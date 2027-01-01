import { expect, test } from "bun:test";
import type { ForkServiceAvailability } from "@superset/shared/fork-integrations";
import { forkHost } from "renderer/test-utils/fork-host";
import { render } from "renderer/test-utils/fork-ui";
import { ForkServiceNotices } from "./ForkServiceNotices";

const status = (
	values: Partial<ForkServiceAvailability>,
): ForkServiceAvailability => ({
	connectionId: "one",
	provider: "bitbucket",
	since: 1,
	retryAt: 1,
	...values,
});

function notices(statuses: ForkServiceAvailability[]) {
	const { wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({
				version: 16,
				connections: [],
				brokerUrl: "",
			}),
			"forkConnections.availability": () => statuses,
		},
	});
	return render(<ForkServiceNotices sidebar={false} />, { wrapper });
}

test("a refused login asks to reconnect, a stopped service says to wait", async () => {
	const view = notices([
		status({ refused: true }),
		status({ connectionId: "two", provider: "jira" }),
		status({ connectionId: "three", provider: "github", refused: true }),
	]);
	expect(await view.findByText("Reconnect Bitbucket")).toBeDefined();
	expect(view.getByText("Jira unreachable")).toBeDefined();
	expect(view.queryByText(/GitHub/)).toBeNull();
});
