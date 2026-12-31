import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSurface } from "../../../scripts/cli-surface";

const SKILLS = resolve(
	import.meta.dir,
	"../../../../../plugins/paradev/skills",
);
const { commands, globalOptions } = await buildSurface();
const byAlias = new Map(
	Object.entries(commands).flatMap(([path, { aliases = [] }]) =>
		aliases.map((alias) => [
			[...path.split(" ").slice(0, -1), alias].join(" "),
			path,
		]),
	),
);
const forkOptions = new Set(
	Object.entries(commands)
		.filter(([path]) => path.startsWith("fork-"))
		.flatMap(([, { options }]) => options)
		.concat(globalOptions)
		.map(({ name }) => name),
);

/** The words of a shell line, up to its comment. */
function wordsOf(line: string): string[] {
	const words: string[] = line.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
	const comment = words.indexOf("#");
	return words
		.slice(0, comment < 0 ? undefined : comment)
		.map((word) => word.replace(/^["']|["']$/g, ""));
}

function commandLines(skill: string): string[] {
	const blocks = [...skill.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap(
		([, code = ""]) => code.replaceAll("\\\n", " ").split("\n"),
	);
	const inline = [...skill.matchAll(/`(paradev [^`\s]+ [^`\n]+)`/g)].map(
		([, code = ""]) => code,
	);
	return [...blocks, ...inline].filter((line) => line.startsWith("paradev "));
}

function problemsOf(line: string): string[] {
	const words = wordsOf(line).slice(1);
	let path = "";
	while (words[0]) {
		const next = `${path} ${words[0]}`.trim();
		const found = commands[next] ? next : byAlias.get(next);
		if (!found) break;
		path = found;
		words.shift();
	}
	const command = commands[path];
	if (!command?.runnable) return ["unknown command"];
	if (words.includes("--help")) return [];
	const options = [...command.options, ...globalOptions];
	const problems: string[] = [];
	let values = 0;
	while (words.length) {
		const word = words.shift() as string;
		if (!word.startsWith("--")) {
			values++;
			continue;
		}
		const option = options.find(
			({ name }) => word === `--${name}` || word === `--no-${name}`,
		);
		if (!option) {
			problems.push(`unknown option ${word}`);
			continue;
		}
		if (option.type === "boolean") continue;
		const value = words.shift();
		if (!value || (option.enum && !option.enum.includes(value)))
			problems.push(`${word} does not take ${value}`);
	}
	const { args } = command;
	const most = args.some(({ variadic }) => variadic) ? values : args.length;
	if (values < args.filter(({ required }) => required).length || values > most)
		problems.push(`does not take ${values} arguments`);
	return problems;
}

describe("the skills of the fork", () => {
	const names = readdirSync(SKILLS).filter((name) => name.startsWith("fork-"));
	for (const name of names) {
		const skill = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");

		test(`${name} shows only commands that work`, () => {
			const lines = commandLines(skill);
			expect(lines).not.toEqual([]);
			expect(
				lines.flatMap((line) =>
					problemsOf(line).map((problem) => `${line}: ${problem}`),
				),
			).toEqual([]);
			const named = [...skill.matchAll(/`--(?:no-)?([a-z-]+)[^`]*`/g)].map(
				([, option = ""]) => option,
			);
			expect(named.filter((option) => !forkOptions.has(option))).toEqual([]);
		});
	}
});
