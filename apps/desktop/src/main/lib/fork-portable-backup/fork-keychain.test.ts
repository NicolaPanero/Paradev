import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { KEYCHAIN_SCRIPT } from "./fork-keychain";

test("exports both named and accountless Keychain items", () => {
	const service = "gh:github.com";
	const namedData = Buffer.from("named test token").toString("base64");
	const legacyData = Buffer.from("legacy test token").toString("base64");
	const objc = Object.assign((value: unknown) => value, {
		NSString: {
			alloc: {
				initWithDataEncoding: () =>
					JSON.stringify({ action: "read", services: [service] }),
			},
		},
		NSFileHandle: { fileHandleWithStandardInput: {} },
		SecItemCopyMatching(
			query: { r_Attributes?: boolean; acct?: string },
			result: unknown[],
		) {
			if (query.r_Attributes) {
				const attributes = [
					{ svce: service, acct: "test-account" },
					{ svce: service },
				];
				result[0] = {
					count: attributes.length,
					objectAtIndex: (index: number) => ({
						objectForKey: (key: "svce" | "acct") => attributes[index][key],
					}),
				};
				return 0;
			}
			if (typeof query.acct !== "string") return -50;
			result[0] = {
				base64EncodedStringWithOptions: () =>
					query.acct === "" ? legacyData : namedData,
			};
			return 0;
		},
	});
	const output = runInNewContext(`${KEYCHAIN_SCRIPT}\nrun()`, {
		$: objc,
		ObjC: {
			import() {},
			unwrap: (value: unknown) => value,
			castRefToObject: (value: unknown) => value,
		},
		Ref: () => [],
	});
	expect(JSON.parse(output)).toEqual([
		{ service, account: "test-account", data: namedData },
		{ service, account: "", data: legacyData },
	]);
});
