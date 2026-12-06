import { expect, test } from "bun:test";
import { repositoryName } from "./repositoryName";

test("takes the repository name from HTTPS and SSH URLs", () => {
	expect(repositoryName("https://github.com/me/website.git")).toBe("website");
	expect(repositoryName("git@github.com:me/api.git ")).toBe("api");
	expect(repositoryName("https://example.com/group/tool/")).toBe("tool");
});
