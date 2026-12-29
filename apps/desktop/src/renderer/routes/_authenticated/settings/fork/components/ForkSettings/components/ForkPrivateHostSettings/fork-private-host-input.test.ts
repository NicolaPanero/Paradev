import { expect, test } from "bun:test";
import { privateHostInput } from "./privateHostInput";

const code = "A".repeat(43);

test("only an HTTPS tailnet origin and a full pairing code are sent", () => {
	expect(privateHostInput(" https://dev.example.ts.net:8443/ ", code)).toEqual({
		url: "https://dev.example.ts.net:8443",
		code,
	});
	expect(privateHostInput("http://dev.example.ts.net", code)).toEqual({
		error: "url",
	});
	expect(privateHostInput("https://example.com", code)).toEqual({
		error: "url",
	});
	expect(privateHostInput("https://dev.example.ts.net/path", code)).toEqual({
		error: "url",
	});
	expect(privateHostInput("https://dev.example.ts.net", "short")).toEqual({
		error: "code",
	});
});
