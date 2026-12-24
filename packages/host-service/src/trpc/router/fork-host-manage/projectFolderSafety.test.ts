import { expect, test } from "bun:test";
import { projectFolderRefusal } from "./projectFolderSafety";

const base = {
	home: "/home/dev",
	appHome: "/home/dev/.paradev-private",
	otherPaths: ["/home/dev/projects/other"],
};

test("allows a project folder of its own", () => {
	expect(
		projectFolderRefusal({ ...base, folder: "/home/dev/projects/app" }),
	).toBeNull();
	expect(
		projectFolderRefusal({
			...base,
			folder: "/home/dev/.paradev-private/projects/app/",
		}),
	).toBeNull();
});

test("refuses system, home and shared folders", () => {
	const refusal = (folder: string) => projectFolderRefusal({ ...base, folder });
	expect(refusal("projects/app")).toBe("not-absolute");
	expect(refusal("/")).toBe("system-folder");
	expect(refusal("/home")).toBe("system-folder");
	expect(refusal("/home/dev")).toBe("system-folder");
	expect(refusal("/home/dev/")).toBe("system-folder");
	expect(refusal("/home/dev/.paradev-private")).toBe("contains-app-data");
	expect(refusal("/home/dev/projects")).toBe("shared-with-project");
	expect(refusal("/home/dev/projects/other/sub")).toBe("shared-with-project");
	expect(refusal("/home/dev/projects/other/../x")).toBeNull();
});
