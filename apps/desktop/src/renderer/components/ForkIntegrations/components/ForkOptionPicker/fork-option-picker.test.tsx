import { expect, test } from "bun:test";
import { fireEvent, flush, render } from "renderer/test-utils/fork-ui";
import { ForkOptionPicker } from "./ForkOptionPicker";

const options = Array.from({ length: 250 }, (_, index) => ({
	value: `id-${index}`,
	label: `Customer ${index}`,
	detail: index === 249 ? "Rome office" : undefined,
}));

async function picker(value: string[], multiple = false) {
	const choices: string[][] = [];
	const view = render(
		<ForkOptionPicker
			id="customer"
			options={options}
			value={value}
			onChange={(next) => choices.push(next)}
			multiple={multiple}
			placeholder="Any customer"
		/>,
	);
	fireEvent.click(view.getByRole("combobox", { expanded: false }));
	await flush();
	const search = (text: string) =>
		fireEvent.change(view.getByPlaceholderText("Search..."), {
			target: { value: text },
		});
	const names = () =>
		view.getAllByRole("option").map((option) => option.textContent);
	return { view, choices, search, names };
}

test("a long list shows its first options, and a search finds the others", async () => {
	const { view, choices, search, names } = await picker([]);
	expect(names()).toHaveLength(100);
	expect(view.getByText("Type to see more options.")).toBeDefined();
	search("office customer");
	expect(names()).toEqual(["Customer 249Rome office"]);
	fireEvent.click(view.getByRole("option"));
	expect(choices).toEqual([["id-249"]]);
});

test("chosen options come first, and one that no longer exists can be removed", async () => {
	const { view, choices, names } = await picker(["id-120", "gone"], true);
	expect(names().slice(0, 3)).toEqual(["gone", "Customer 120", "Customer 0"]);
	fireEvent.click(view.getByRole("option", { name: "gone" }));
	expect(choices).toEqual([["id-120"]]);
});
