import { expect, test } from "bun:test";
import { forkHost } from "renderer/test-utils/fork-host";
import { act, fireEvent, render, waitFor } from "renderer/test-utils/fork-ui";
import { ForkBotMemory } from "./ForkBotMemory";

test("a correction does not replace what the bot wrote after it began", async () => {
	let memory = { text: "Ask Rosa", revision: "1", path: "~/ada/MEMORY.md" };
	const saves: unknown[] = [];
	const { client, wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({ version: 13, connections: [] }),
			"forkTasks.botMemory": () => memory,
		},
		mutations: {
			"forkTasks.botSaveMemory": (input) => {
				saves.push(input);
				throw new Error("The bot changed its memory");
			},
		},
	});
	const view = render(<ForkBotMemory id="ada" />, { wrapper });
	const text = (await view.findByLabelText("Memory")) as HTMLTextAreaElement;
	fireEvent.change(text, { target: { value: "Ask Rosa first" } });
	memory = { ...memory, text: "Ask Rosa or Ugo", revision: "2" };
	await act(() => client.refetchQueries());
	fireEvent.click(view.getByRole("button", { name: "Save" }));
	await view.findByRole("alert");
	expect(saves).toEqual([{ id: "ada", text: "Ask Rosa first", revision: "1" }]);

	fireEvent.click(view.getByRole("button", { name: "Discard changes" }));
	await waitFor(() => expect(text.value).toBe("Ask Rosa or Ugo"));
	expect(view.queryByRole("button", { name: "Save" })).toBeNull();
});
