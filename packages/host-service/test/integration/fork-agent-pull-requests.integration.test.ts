import { afterEach, expect, test } from "bun:test";
import { ForkConnectionStore } from "../../src/fork-integrations/fork-store";
import { forkProviderFixture } from "../helpers/fork-provider-fixture";
import { createBasicScenario } from "../helpers/scenarios";

const scope = "00000000-0000-0000-0000-000000000001";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const dispose of cleanups.splice(0).reverse()) await dispose();
});

async function bitbucketWorkspace() {
	const fixture = forkProviderFixture();
	const scenario = await createBasicScenario({
		hostOptions: { forkTransport: fixture.transport },
	});
	cleanups.push(() => scenario.dispose());
	const { host, repo, workspaceId } = scenario;
	await repo.git.addRemote("origin", "git@bitbucket.org:team/app.git");
	const store = new ForkConnectionStore(host.db, scope);
	const account = store.create("bitbucket", "token", null);
	store.save(account, { email: "qa@example.test", token: "bb-agent" });
	const { forkConnections, forkScm } = host.trpc;
	return {
		fixture,
		forkScm,
		place: { workspaceId, number: 7 },
		open: () =>
			forkConnections.setAgentAccess.mutate({ id: account.id, enabled: true }),
	};
}

test("agents reach pull requests only after the user opens the account to them", async () => {
	const { fixture, forkScm, place, open } = await bitbucketWorkspace();
	await expect(forkScm.agentPullRequest.query(place)).rejects.toThrow(
		'"Let agents use Bitbucket"',
	);
	expect(fixture.calls).toEqual([]);
	await open();
	expect(await forkScm.agentPullRequest.query(place)).toMatchObject({
		number: 7,
		title: "Fix login",
		state: "open",
		from: "feature",
		into: "main",
		reviewers: [{ name: "Bob", state: "pending" }],
		checks: [{ name: "Build", state: "SUCCESSFUL" }],
	});
});

test("an agent comments on the code, answers a thread and closes it", async () => {
	const { fixture, forkScm, place, open } = await bitbucketWorkspace();
	await open();
	const review = (
		input: Parameters<typeof forkScm.agentReview.mutate>[0]["review"],
	) => forkScm.agentReview.mutate({ ...place, review: input });
	await review({ action: "comment", body: "Why?", path: "src/a.ts", line: 3 });
	await review({ action: "reply", body: "Fixed", commentId: "1" });
	await review({ action: "resolve", commentId: "1" });
	expect(
		fixture.calls
			.filter((call) => call.method === "POST")
			.map((call) => call.body),
	).toEqual([
		{ content: { raw: "Why?" }, inline: { path: "src/a.ts", to: 3 } },
		{ content: { raw: "Fixed" }, parent: { id: 1 } },
		{},
	]);
	const { comments } = await forkScm.agentPullRequestComments.query(place);
	expect(comments).toMatchObject([
		{ body: "Why?", path: "src/a.ts", line: 3 },
		{ body: "Fixed", parentId: "1" },
	]);
	await expect(
		review({ action: "comment", body: "Why?", path: "src/a.ts" }),
	).rejects.toThrow("needs a file and a line");
});
