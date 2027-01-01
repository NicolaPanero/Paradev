import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { HostDb } from "../db";
import { ensureForkTables } from "../db/fork-tables";
import { forgetForkSecret, openForkSecret } from "./fork-secret-cache";
import { ForkConnectionStore } from "./fork-store";

test("a stored secret is opened once until it is forgotten", () => {
	let opened = 0;
	const open = (data: Buffer) => {
		opened += 1;
		return data.toString();
	};
	const sealed = Buffer.from("one stored secret").toString("base64");
	for (let i = 0; i < 100; i++)
		expect(openForkSecret(sealed, open)).toBe("one stored secret");
	expect(opened).toBe(1);
	forgetForkSecret(sealed);
	openForkSecret(sealed, open);
	expect(opened).toBe(2);
	forgetForkSecret(sealed);
});

test("a changed or removed account never answers with its old secret", () => {
	const sqlite = new Database(":memory:");
	ensureForkTables(sqlite);
	try {
		const store = new ForkConnectionStore(
			drizzle(sqlite) as unknown as HostDb,
			"org",
		);
		const account = store.create("bitbucket", "token", null);
		store.save(account, { token: "first" });
		const read = store.get(account.id);
		if (read) read.secret.token = "changed by a caller";
		expect(store.get(account.id)?.secret.token).toBe("first");
		store.save(account, { token: "second" });
		expect(store.get(account.id)?.secret.token).toBe("second");
		store.disconnect(account.id);
		expect(store.get(account.id)?.secret).toEqual({});
	} finally {
		sqlite.close();
	}
});
