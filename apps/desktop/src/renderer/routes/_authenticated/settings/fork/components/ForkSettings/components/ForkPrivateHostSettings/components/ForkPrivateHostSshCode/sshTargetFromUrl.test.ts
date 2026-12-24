import { expect, test } from "bun:test";
import { sshTargetFromUrl } from "./sshTargetFromUrl";

test("uses the machine name of the host address", () => {
	expect(sshTargetFromUrl(" https://alwaysfree.tail4268ec.ts.net:8443 ")).toBe(
		"alwaysfree",
	);
	expect(sshTargetFromUrl("not a url")).toBe("");
});
