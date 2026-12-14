// Local browser smoke test. All requests and agent events stay in this process.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium, webkit } = createRequire(
	new URL("../../../apps/storybook/package.json", import.meta.url),
)("playwright");
const dir = process.argv[2];
const runtime = fileURLToPath(new URL("./runtime/", import.meta.url));
const browser =
	process.env.MOBILE_ENGINE === "webkit"
		? await webkit.launch()
		: await chromium.launch({ channel: "chrome", headless: true });
try {
	const page = await browser.newPage({
		viewport: process.env.MOBILE_COMPACT
			? { width: 320, height: 640 }
			: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
		colorScheme: process.env.MOBILE_COMPACT ? "light" : "dark",
	});
	page.setDefaultTimeout(4500);
	let sock,
		send,
		stop,
		seq = 0,
		history = 0,
		uploads = [],
		fail = true;
	const errors = [];
	page.on("pageerror", (err) => {
		errors.push(err.message);
		console.error(err.message);
	});

	await page.routeWebSocket(/^wss:/, (ws) => (sock = ws));
	const sessionId = "demo";
	const workspaces = [
		{
			id: "work",
			name: "Partenze",
			projectId: "travel",
			projectName: "Viaggi",
			branch: "main",
			type: "local",
		},
		{
			id: "second",
			name: "Portfolio",
			projectId: "site",
			projectName: "Sito",
			branch: "design",
		},
	];
	const chats = [
		{
			sessionId,
			scopeId: "work",
			title: "Foto di copertina",
			harness: "codex-acp",
			live: true,
			status: "idle",
			agentConfigId: "codex",
			terminalId: "terminal",
			harnessSessionId: "native",
		},
		{
			sessionId: "other",
			scopeId: "work",
			title: "Other",
			harness: "claude-acp",
			live: true,
			status: "idle",
		},
		{
			sessionId: "review",
			scopeId: "second",
			title: "Landing page",
			harness: "claude-acp",
			live: true,
			status: "awaiting_input",
		},
	];
	let created, launch, transfer, answer, mode, config;
	const env = (event) => ({ cursor: { epoch: 1, seq: ++seq }, event });
	const item = (id, kind, text) => ({
		type: "item",
		item: { id, kind, text },
		turnId: "t",
	});
	await page.route("**/*", async (r) => {
		const path = new URL(r.request().url()).pathname;
		if (r.request().method() === "GET") {
			const file = path === "/" ? "index.html" : path.slice(1);
			if (
				![
					"client.js",
					"message.js",
					"mobile.js",
					"interaction.js",
					"navigation.js",
					"icon-192.png",
					"icon-512.png",
					"index.html",
					"style.css",
					"manifest.webmanifest",
				].includes(file)
			)
				return r.fulfill({ status: 404 });
			return r.fulfill({
				path: runtime + file,
				headers: {
					"Content-Security-Policy":
						"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
				},
			});
		}
		const data = r.request().postDataJSON();
		let response = [];
		if (path === "/workspaces") response = workspaces;
		if (path === "/projects")
			response = [
				{ id: "travel", name: "Viaggi" },
				{ id: "site", name: "Sito" },
			];
		if (path === "/chats")
			response = chats.filter(
				(chat) => !data.workspaceId || chat.scopeId === data.workspaceId,
			);
		if (path === "/openWorkspace") {
			created = data;
			const workspace = {
				...data,
				branch: data.branch ?? `pr-${data.pr}`,
				type: data.checkout,
				projectName: "Viaggi",
			};
			workspaces.push(workspace);
			response = { workspace };
		}
		if (
			path === "/files" &&
			data.workspaceId === "work" &&
			data.query === "tile"
		)
			response = {
				matches: [{ name: "Tile.tsx", relativePath: "src/Tile.tsx" }],
			};
		if (path === "/branches")
			response = { branches: [{ name: "main", isHead: true }] };
		if (path === "/agents")
			response = [
				{ id: "codex", presetId: "codex", label: "Codex" },
				{ id: "claude", presetId: "claude", label: "Claude Code" },
			];
		if (path === "/accounts")
			response = [{ selection: "personal", label: "Personal" }];
		if (path === "/models")
			response = {
				configOptions: [
					{
						category: "model",
						options: [{ id: "model-a", label: "Test model" }],
					},
				],
			};
		if (path === "/transfer") {
			transfer = data;
			response = { targetSessionId: "converted" };
		}
		if (path === "/start") {
			launch = data;
			const chat = {
				sessionId: `session-${chats.length}`,
				scopeId: data.workspaceId,
				title: "New task",
				harness: data.harness,
				agentConfigId: data.agentConfigId,
				live: true,
				status: "idle",
				terminalId: data.terminalId,
				harnessSessionId: "new-native",
			};
			chats.unshift(chat);
			response = { sessionId: chat.sessionId };
		}
		if (path === "/gitStatus")
			response = {
				staged: [
					{ path: "title.js", status: "modified", additions: 1, deletions: 1 },
				],
				unstaged: [{ path: "new.js", status: "untracked" }],
				againstBase: [],
			};
		if (path === "/diff")
			response = {
				patch:
					data.category === "staged"
						? "diff --git a/title.js b/title.js\n--- a/title.js\n+++ b/title.js\n@@ -1 +1 @@\n-old\n+new"
						: "",
			};
		if (path === "/respond") answer = data;
		if (path === "/mode") mode = data;
		if (path === "/config") config = data;
		if (path === "/history") {
			history++;
			response = {
				ok: true,
				envelopes: data.sessionId.startsWith("session-")
					? []
					: Array.from({ length: 200 }, (_, i) =>
							env(
								item(
									`m${i}`,
									i % 2 ? "agent_message" : "user_message",
									i === 199
										? "Carica le foto che vuoi confrontare."
										: `Messaggio di prova ${i}`,
								),
							),
						),
			};
		}
		if (path === "/upload") {
			uploads.push(data.originalFilename);
			if (fail && uploads.length === 2) {
				fail = false;
				return r.fulfill({
					status: 503,
					json: { error: { message: "Retry upload" } },
				});
			}
			response = {
				attachmentId: `id${uploads.length}`,
				mediaType: data.mediaType,
			};
		}
		if (path === "/send") {
			send = data;
			response = { itemId: "u", queued: false };
		}
		if (path === "/stop") {
			stop = data;
			response = {};
		}
		return r.fulfill({ json: { result: { data: response } } });
	});

	const waitFor = (s) =>
		page.waitForFunction(
			(s) => document.querySelector("#turn-label").textContent.includes(s),
			s,
		);
	await page.goto("https://mock.local/");
	await waitFor("Connected");
	await page.evaluate(() => (window.first = document.querySelector("article")));
	const photos = await page.evaluate(() =>
		["#dc8b56", "#359eab", "#837cb1", "#526695"].map((tone, i) => {
			const canvas = document.createElement("canvas");
			canvas.width = 192;
			canvas.height = 192;
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = tone;
			ctx.fillRect(0, 0, 192, 192);
			ctx.fillStyle = "#ffe7bc";
			ctx.beginPath();
			ctx.arc(34 + i * 22, 55, 23, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = "#14284080";
			ctx.beginPath();
			ctx.moveTo(0, 160);
			ctx.lineTo(116 - i * 16, 70);
			ctx.lineTo(192, 148);
			ctx.lineTo(192, 192);
			ctx.lineTo(0, 192);
			ctx.fill();
			return canvas.toDataURL().split(",")[1];
		}),
	);
	const file = (n) => ({
		name: `${n}.png`,
		mimeType: "image/png",
		buffer: Buffer.from(
			photos[["Lake", "Peak", "City", "Dawn"].indexOf(n)],
			"base64",
		),
	});
	await page
		.locator("[name=attachment]")
		.setInputFiles([file("Lake"), file("Peak"), file("City")]);
	await page.locator(".preview button:not(.inspect)").nth(1).click();
	await page.locator("[name=attachment]").setInputFiles([file("Dawn")]);
	await page.locator(".inspect").first().click();
	await page.locator(".image-view button").click();
	await page.fill("#composer textarea", "Quale copertina useresti?");
	if (dir) await page.screenshot({ path: `${dir}/attachments.png` });
	await page.click(".send");
	await page.waitForFunction(() =>
		document.querySelector("#status").textContent.includes("Retry upload"),
	);
	assert.equal(await page.locator(".preview").count(), 3);
	await page.click(".send");
	await waitFor("Waiting");
	assert.deepEqual(uploads, ["Lake.png", "City.png", "City.png", "Dawn.png"]);
	assert.equal(send.content.length, 4);
	const now = Date.now();
	sock.send(
		JSON.stringify(
			env({
				type: "item",
				item: {
					id: "u",
					kind: "user_message",
					clientId: send.clientId,
					content: send.content,
				},
			}),
		),
	);
	sock.send(
		JSON.stringify(
			env({
				type: "turn",
				turn: { id: "t", status: "running", startedAtMs: now },
			}),
		),
	);
	await waitFor("Working");
	sock.send(
		JSON.stringify(
			env({
				type: "item",
				item: {
					id: "tool",
					kind: "tool_call",
					status: "running",
					title: "Reading 3 images",
				},
			}),
		),
	);
	await waitFor("Reading");
	sock.send(
		JSON.stringify(
			env({
				type: "item",
				item: {
					id: "tool",
					kind: "tool_call",
					status: "completed",
					title: "Read 3 images",
				},
			}),
		),
	);
	await page.waitForSelector('details[data-state="completed"]');
	await page.evaluate(() => {
		window.mutations = 0;
		new MutationObserver((records) => {
			for (const r of records) mutations += r.addedNodes.length;
		}).observe(document.querySelector("#transcript"), { childList: true });
	});
	for (const char of "Userei la seconda immagine. Lo spazio a destra è perfetto per il titolo.")
		sock.send(
			JSON.stringify({
				delta: { type: "text", itemId: "answer", append: char },
			}),
		);
	await waitFor("Writing");
	await page.waitForFunction(() =>
		document
			.querySelector("article:last-child")
			.textContent.endsWith("titolo."),
	);
	assert.equal(
		await page.evaluate(
			() => window.first === document.querySelector("article"),
		),
		true,
	);
	assert.equal(await page.evaluate(() => window.mutations), 1);
	assert.equal(await page.locator("article").count(), 203);
	if (dir) await page.screenshot({ path: `${dir}/stream.png` });
	await page.evaluate(
		() => (document.querySelector("#chat-scroll").scrollTop = 10),
	);
	await page.waitForSelector("#latest");
	sock.send(
		JSON.stringify({ delta: { type: "text", itemId: "answer", append: "!" } }),
	);
	await page.waitForFunction(() =>
		document.querySelector("article:last-child").textContent.endsWith("!"),
	);
	assert.equal(
		await page.evaluate(() => document.querySelector("#chat-scroll").scrollTop),
		10,
	);
	await page.click("#latest");
	await Promise.all([
		page.waitForResponse((res) => res.url().endsWith("/stop")),
		page.click("#stop"),
	]);
	assert.equal(stop.turnId, "t");
	const msg = env({
		type: "turn",
		turn: {
			id: "t",
			status: "interrupted",
			startedAtMs: now,
			completedAtMs: Date.now(),
		},
	});
	sock.send(JSON.stringify(msg));
	await waitFor("Stopped");
	const final = [
		"# Heading",
		"**ok** <img src='https://invalid.example/a'>",
		"![image](https://invalid.example/b)",
		"| key | value |",
		"| --- | --- |",
		"| a | b |",
		"```diff",
		"+abc",
		"-123",
		"```",
	].join("\n");
	sock.send(JSON.stringify(env(item("answer", "agent_message", final))));
	await page.waitForSelector(".reply .addition");
	assert.equal(await page.locator(".reply td").count(), 2);
	assert.equal(
		await page.locator(".reply img, .reply a, .reply script").count(),
		0,
	);
	assert.equal(await page.locator(".reply h3").textContent(), "Heading");
	await page.fill("#composer textarea", "My draft");
	await page.context().setOffline(true);
	await waitFor("Offline");
	await page.context().setOffline(false);
	await waitFor("Stopped");
	assert(sock.url().includes(`since=1%3A${seq}`), sock.url());
	assert.equal(history, 1);
	await page.evaluate(() => {
		const e = document.querySelector("#session");
		e.value = "other";
		e.dispatchEvent(new Event("change"));
	});
	await waitFor("Connected");
	assert.equal(await page.inputValue("#composer textarea"), "");
	await page.evaluate(() => {
		const e = document.querySelector("#session");
		e.value = "demo";
		e.dispatchEvent(new Event("change"));
	});
	await waitFor("Connected");
	assert.equal(await page.inputValue("#composer textarea"), "My draft");
	const expectFit = async () =>
		assert.equal(
			await page.evaluate(() =>
				[
					document.documentElement,
					...document.querySelectorAll(
						"dialog[open], #chat-pane, #composer, .nav-scroll",
					),
				].every((e) => e.scrollWidth <= e.clientWidth + 1),
			),
			true,
		);
	const capture = async (name) => {
		await expectFit();
		if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
	};
	await page.click("#open-navigation");
	await page.waitForSelector("#chat-list .chat-flag");
	await capture("drawer");
	await page.fill("#find-chat", "Landing");
	await page.click("#chat-list button");
	await page.waitForFunction(
		() => document.querySelector("#session").value === "review",
	);
	await waitFor("Connected");
	assert.equal(await page.inputValue("#workspace"), "second");
	await page.click("#open-navigation");
	await page
		.locator("#chat-list button")
		.filter({ hasText: "Foto di copertina" })
		.click();
	await page.waitForFunction(
		() => document.querySelector("#session").value === "demo",
	);
	await waitFor("Connected");
	assert.equal(await page.inputValue("#composer textarea"), "My draft");
	const sessionState = {
		status: "idle",
		harness: "codex-acp",
		availableModes: [
			{ id: "default", label: "Default" },
			{ id: "plan", label: "Plan" },
		],
		modeId: "default",
		configOptions: [
			{
				label: "Model",
				id: "model",
				currentValue: "one",
				options: [
					{ id: "one", label: "One" },
					{ id: "two", label: "Two" },
				],
			},
		],
		availableCommands: [{ name: "compact", description: "Summarize context" }],
	};
	sock.send(JSON.stringify(env({ type: "session", session: sessionState })));
	await page.fill("#composer textarea", "Review @tile");
	await page.click("#commands button");
	assert.equal(
		await page.inputValue("#composer textarea"),
		"Review src/Tile.tsx ",
	);
	await page.fill("#composer textarea", "/co");
	await page.click("#commands button");
	assert.equal(await page.inputValue("#composer textarea"), "/compact ");
	await page.click("#chat-actions");
	await page.getByLabel("Permission mode").selectOption("plan");
	await page.waitForSelector("#sheet", { state: "hidden" });
	assert.equal(mode.modeId, "plan");
	await page.click("#chat-actions");
	await page.locator("#sheet select").last().selectOption("two");
	await page.waitForSelector("#sheet", { state: "hidden" });
	assert.equal(config.value, "two");
	await page.click("#chat-actions");
	await page.getByText("Review changes").click();
	await page
		.locator(".code-change summary")
		.filter({ hasText: "title.js" })
		.click();
	await page.waitForSelector(".code-change pre .addition");
	await capture("diff");
	await page.click(".sheet-head button");
	const approval = {
		id: "ask",
		kind: "approval_request",
		title: "Choose a format",
		status: "pending",
		form: {
			message: "Which file?",
			fields: [
				{
					id: "type",
					title: "Format",
					input: "single",
					required: true,
					options: [
						{ value: "png", label: "PNG" },
						{ value: "jpg", label: "JPEG" },
					],
				},
			],
		},
	};
	sock.send(
		JSON.stringify(
			env({
				type: "item",
				item: {
					kind: "plan",
					id: "plan",
					entries: [{ status: "in_progress", text: "Prepare assets" }],
				},
			}),
		),
	);
	sock.send(JSON.stringify(env({ type: "item", item: approval })));
	await page.click("#review-input");
	await page.getByLabel("PNG").check();
	await capture("approval");
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/respond")),
		page.click(".questions [type=submit]"),
	]);
	assert.deepEqual(answer.decision, { type: "form", values: { type: "png" } });
	sock.send(
		JSON.stringify(
			env({ type: "item", item: { ...approval, status: "answered" } }),
		),
	);
	await page.waitForSelector("#review-input", { state: "hidden" });
	await page.click("#switch-agent");
	assert.equal(await page.locator("#agent-options label").count(), 1);
	await page.click('#account-options [data-value="personal"]');
	await page.selectOption("#model", "model-a");
	await page.waitForSelector("#transfer:enabled");
	await capture("switch");
	await page.click("#transfer");
	await page.waitForSelector("#launcher", { state: "hidden" });
	await page.waitForFunction(
		() => document.querySelector("#session").value === "session-3",
	);
	await waitFor("Connected");
	assert.equal(transfer.sourceSessionId, "native");
	assert.equal(transfer.targetConfigId, "claude");
	assert.equal(transfer.targetAccountSelection, "personal");
	assert.equal(launch.resume.harnessSessionId, "converted");
	assert.equal(launch.modelId, "model-a");
	assert.equal(launch.strictResume, true);
	await page.click("#open-navigation");
	await page.getByRole("button", { name: "New workspace in Viaggi" }).click();
	await page.fill("input[name=name]", "Copertina");
	await page.fill("input[name=branch]", "photos/cover");
	await page.fill("input[name=base]", "main");
	await capture("workspace");
	await page.click("#sheet button[type=submit]");
	await page.waitForSelector("#launcher");
	assert.equal(created.branch, "photos/cover");
	assert.equal(created.baseBranch, "main");
	assert.equal(created.projectId, "travel");
	await page.fill("#first-message", "Update the cover");
	await page.click("#new");
	await page.waitForFunction(
		() => document.querySelector("#session").value === "session-4",
	);
	await waitFor("Connected");
	assert.equal(send.sessionId, "session-4");
	assert.equal(send.content[0].text, "Update the cover");
	assert.equal(launch.workspaceId, created.id);
	await page.click("#open-navigation");
	await page
		.locator("#workspace-list button")
		.filter({ hasText: "Partenze" })
		.click();
	await page.waitForFunction(
		() => document.querySelector("#session").value === "session-3",
	);
	await waitFor("Connected");
	sock.send(
		JSON.stringify(
			env({
				type: "turn",
				turn: {
					id: "live-followup",
					startedAtMs: Date.now(),
					status: "running",
				},
			}),
		),
	);
	await waitFor("Working");
	await page.click("#switch-agent");
	assert.equal(await page.locator("#transfer").isDisabled(), true);
	await page.click("#close-launch");
	await page.fill("#composer textarea", "Check the links too");
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/send")),
		page.click(".send"),
	]);
	assert.equal(send.softSteer.expectedTurnId, "live-followup");
	await page.click("#follow-up");
	await page.fill("#composer textarea", "And then list the files");
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/send")),
		page.click(".send"),
	]);
	assert.equal(send.softSteer, undefined);
	await page.click("#open-navigation");
	await page.click("#add-workspace");
	await page.locator(".project-option").first().click();
	await page.selectOption("#sheet select", "pr");
	await page.fill("input[name=pr]", "69");
	await page.click("#sheet button[type=submit]");
	await page.waitForSelector("#launcher");
	assert.equal(created.pr, 69);
	assert.equal(created.branch, undefined);
	await page.click("#close-launch");
	assert.equal(await page.textContent("#workspace-name"), "Viaggi · pr-69");
	await capture("empty");
	assert.deepEqual(errors, []);
	console.log("PASS", uploads, history);
} finally {
	await browser.close();
}
