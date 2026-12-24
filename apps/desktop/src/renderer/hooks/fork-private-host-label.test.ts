import { expect, test } from "bun:test";
import { forkPrivateHostLabel } from "./fork-private-host-label";

test("a private host is named by the first label of its address", () => {
	expect(
		forkPrivateHostLabel("https://alwaysfree.tail4268ec.ts.net:8443"),
	).toBe("alwaysfree");
});
