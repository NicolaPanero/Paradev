import { afterEach, beforeEach, expect, test } from "bun:test";
import { FORK_CONNECTIONS_SETTINGS } from "renderer/components/ForkIntegrations/constants";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { useSettingsStore } from "renderer/stores/settings-state";
import {
	cleanup,
	fireEvent,
	queryFixture,
	render,
	waitFor,
} from "renderer/test-utils/fork-ui";
import { ForkSettings } from "./ForkSettings";

const original = Element.prototype.scrollIntoView;
let shown: string[] = [];

beforeEach(() => {
	shown = [];
	Element.prototype.scrollIntoView = function () {
		shown.push(this.id);
	};
});
afterEach(() => {
	cleanup();
	Element.prototype.scrollIntoView = original;
	useSettingsStore.getState().setSearchQuery("");
});

function open(part?: string) {
	const query = queryFixture();
	return render(
		<electronTrpc.Provider
			client={electronTrpc.createClient({ links: [] })}
			queryClient={query.client}
		>
			<ForkSettings part={part} />
		</electronTrpc.Provider>,
		{ wrapper: query.wrapper },
	);
}

test("a link to the connections opens the page at that section", async () => {
	open(FORK_CONNECTIONS_SETTINGS.hash);
	await waitFor(() => expect(shown).toEqual(["fork-settings-connections"]));
	expect(document.activeElement?.id).toBe("fork-settings-connections");
});

test("each entry of the index leads to its own section", () => {
	const view = open();
	const index = view.getByRole("navigation", { name: "On this page" });
	const entries = [...index.querySelectorAll("button")];
	for (const entry of entries) fireEvent.click(entry);
	expect(new Set(shown).size).toBe(entries.length);
	expect(
		entries.map(({ textContent }, position) => [
			textContent,
			document.getElementById(shown[position] ?? "")?.querySelector("h3")
				?.textContent,
		]),
	).toEqual(
		expect.arrayContaining([
			["Interface", "Interface"],
			["Storage", "Storage"],
			["Agent updates", "Agent updates"],
		]),
	);
});

test("a search leaves only its results, without the index", () => {
	useSettingsStore.getState().setSearchQuery("jira");
	expect(open().queryByRole("navigation")).toBeNull();
});
