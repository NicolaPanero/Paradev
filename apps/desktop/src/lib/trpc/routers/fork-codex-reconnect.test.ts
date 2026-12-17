import { expect, test } from "bun:test";
import { authorizationLink, loginArguments } from "./fork-codex-reconnect";

const hostUrl = "https://alwaysfree.sample.ts.net:8443";
const input = {
	id: crypto.randomUUID(),
	hostUrl,
	selection: "/home/dev/.codex-work",
};
test("the private host login uses the paired SSH alias and a loopback callback", () => {
	const args = loginArguments(input, hostUrl);
	expect(args).toContain("127.0.0.1:1455:127.0.0.1:1455");
	expect(args.at(-2)).toBe("alwaysfree");
	expect(args.at(-1)).toContain(input.selection);
	expect(() => loginArguments(input, "https://other.sample.ts.net")).toThrow();
	expect(() =>
		loginArguments({ ...input, selection: `${input.selection};exit` }, hostUrl),
	).toThrow();
});
test("only open the Codex sign-in URL for the forwarded callback", () => {
	const url =
		"https://auth.openai.com/oauth/authorize?redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback";
	expect(authorizationLink(url)).toBe(url);
	for (const invalid of [
		url.replace("1455", "1456"),
		url.replace("openai.com", "example.org"),
		`${url}&redirect_uri=other`,
		url.replace("authorize", "other"),
	])
		expect(authorizationLink(invalid)).toBeNull();
});
