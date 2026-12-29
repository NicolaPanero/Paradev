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
	const standalone = process.env.MOBILE_STANDALONE;
	const phone = { width: 402, height: 874 };
	const page = await browser.newPage({
		screen: standalone ? phone : undefined,
		viewport: standalone
			? phone
			: process.env.MOBILE_COMPACT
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
	let draftGroup;
	const pieces = [];
	const pieceBytes = 4 * 1024 * 1024;
	const bytes = new Map();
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
	const limited = {
		status: "idle",
		harness: "claude-acp",
		usageLimit: {
			hitAtMs: 7,
			resetsAtMs: Date.now() + 3600000,
			window: "five_hour",
		},
	};
	const asked = {
		type: "item",
		turnId: "asked",
		item: {
			id: "asked",
			kind: "user_message",
			startedAtMs: 2,
			content: [{ type: "text", text: "Write the report" }],
		},
	};
	const stopped = (error) => ({
		type: "turn",
		turn: { id: "asked", startedAtMs: 1, status: "failed", error },
	});
	let created, launch, transfer, answer, mode, config, patchWorkspace;
	let limitAnswer, switched, recovered;
	const extra = [
		{
			id: "lib",
			workspaceKey: "lib-work",
			path: "/home/dev/library",
			name: "library",
			isGitRepo: true,
			exists: true,
			isolateInWorktrees: true,
			branch: "main",
		},
	];
	const env = (event) => ({ cursor: { epoch: 1, seq: ++seq }, event });
	const item = (id, kind, text) => ({
		type: "item",
		item: { id, kind, text },
		turnId: "t",
	});
	await page.route("https://mock.local/**", async (r) => {
		const path = new URL(r.request().url()).pathname;
		if (r.request().method() === "GET") {
			if (path.startsWith("/attachment-image/")) {
				const body = bytes.get(uploads[Number(path.slice(-12)) - 1]);
				return body
					? r.fulfill({ contentType: "image/png", body })
					: r.fulfill({ status: 404 });
			}
			const file = path === "/" ? "index.html" : path.slice(1);
			if (
				![
					"client.js",
					"message.js",
					"recovery.js",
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
		if (path === "/workspaceFolders" || path === "/projectFolders")
			response = extra;
		if (path === "/browse")
			response =
				data.path === "/home/dev/projects"
					? {
							path: data.path,
							entries: ["api", "Design notes", "web"].map((name) => ({
								name,
								isDirectory: true,
							})),
						}
					: { homePath: "/home/dev", path: "/home/dev/Design", entries: [] };
		if (path === "/createGroup") {
			draftGroup = data;
			response = { projectId: "mixed" };
		}
		if (path === "/addFolder") {
			assert.equal(data.projectId, "travel");
			extra.push({
				id: "notes",
				name: "Design",
				workspaceKey: "notes-work",
				path: data.path,
				exists: true,
				isGitRepo: false,
			});
		}
		if (path === "/folderWorktrees")
			extra[0].isolateInWorktrees = data.isolateInWorktrees;
		if (path === "/removeFolder")
			extra.splice(
				extra.findIndex((f) => f.id === data.id),
				1,
			);
		if (path === "/files")
			response = {
				matches:
					data.workspaceId === "notes-work" && data.query === "brief"
						? [{ name: "brief.txt", relativePath: "brief.txt" }]
						: [],
			};
		if (path === "/diff") patchWorkspace = data.workspaceId;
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
				id: data.id ?? "mixed-work",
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
		if (path === "/respondToLimit") limitAnswer = data;
		if (path === "/limitAccounts")
			response = {
				current: "Personal",
				choices: [
					{ key: "local:/work", name: "Work", managed: false, percent: 12.4 },
					{ key: "router:1", name: "Shared", managed: true, percent: 1 },
				],
			};
		if (path === "/switchAccount") {
			switched = data;
			response = true;
		}
		if (path === "/recover") {
			recovered = data;
			chats.push({
				...chats.find((chat) => chat.sessionId === data.sessionId),
				sessionId: "session-recovered",
			});
			response = "session-recovered";
		}
		if (path === "/mode") mode = data;
		if (path === "/config") config = data;
		if (path === "/history") {
			history++;
			response = {
				ok: true,
				envelopes: data.sessionId.startsWith("session-")
					? []
					: data.sessionId === "limited"
						? [
								env(asked),
								env(stopped({ message: "Limit", kind: "usage_limit" })),
								env({
									type: "item",
									turnId: "asked",
									item: {
										id: "limit-error",
										kind: "notice",
										noticeKind: "error",
										text: "Internal error: You've hit your limit",
									},
								}),
								env({ type: "session", session: limited }),
							]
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
		if (
			path === "/history" &&
			data.sessionId === "demo" &&
			send?.sessionId === "demo"
		)
			response.envelopes.push(
				env({
					type: "item",
					item: { id: "u", kind: "user_message", content: send.content },
				}),
			);
		if (path === "/upload") {
			uploads.push(data.originalFilename);
			bytes.set(data.originalFilename, Buffer.from(data.data.data, "base64"));
			if (fail && uploads.length === 2) {
				fail = false;
				return r.fulfill({
					status: 503,
					json: { error: { message: "Retry upload" } },
				});
			}
			response = {
				attachmentId: `00000000-0000-4000-8000-${String(uploads.length).padStart(12, "0")}`,
				mediaType: data.mediaType,
				originalFilename: data.originalFilename,
				sizeBytes: bytes.get(data.originalFilename).length,
			};
		}
		if (path === "/beginUpload") {
			assert.equal(data.sizeBytes, 2.25 * pieceBytes);
			response = { uploadId: "large", chunkBytes: pieceBytes };
		}
		if (path === "/appendUpload") {
			pieces.push(data);
			if (pieces.length === 2)
				return r.fulfill({
					status: 503,
					json: { error: { message: "Retry piece" } },
				});
		}
		if (path === "/finishUpload")
			response = {
				attachmentId: "00000000-0000-4000-8000-00000000abcd",
				mediaType: "text/csv",
				originalFilename: "export.csv",
				sizeBytes: 2.25 * pieceBytes,
			};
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
	if (standalone)
		await page.addInitScript(() =>
			Object.defineProperty(navigator, "standalone", { value: true }),
		);
	await page.goto("https://mock.local/");
	await waitFor("Connected");
	await page.evaluate(() => (window.first = document.querySelector("article")));
	if (standalone) {
		for (const [height, offsetTop, expectedHeight, expectedTop] of [
			[812, 0, 874, 0],
			[812, 42, 874, 0],
			[812, -24, 874, 0],
			[489, 112, 489, 112],
			[489, 420, 489, 385],
			[812, 63, 874, 0],
			[812, 0, 874, 0],
		]) {
			const frame = await page.evaluate(
				async ({ height, offsetTop }) => {
					const style = document.documentElement.style;
					style.setProperty("--top", "62px");
					style.setProperty("--bottom", height === 489 ? "0px" : "34px");
					Object.defineProperties(window.visualViewport, {
						height: { configurable: true, value: height },
						offsetTop: { configurable: true, value: offsetTop },
					});
					window.visualViewport.dispatchEvent(new Event("resize"));
					window.visualViewport.dispatchEvent(new Event("scroll"));
					await new Promise((resolve) => requestAnimationFrame(resolve));
					const shell = document.querySelector("main").getBoundingClientRect();
					return [
						shell.height,
						shell.top,
						document.querySelector(".chat-bar").getBoundingClientRect().top,
					];
				},
				{ height, offsetTop },
			);
			assert.deepEqual(frame, [expectedHeight, expectedTop, 62 + expectedTop]);
		}
		const tops = await page.evaluate(async () => {
			const scroll = document.querySelector("#chat-scroll");
			const positions = [];
			for (const top of [0, scroll.scrollHeight, 38, scroll.scrollHeight]) {
				scroll.scrollTop = top;
				document.querySelector("main").scrollTop = 50;
				window.scrollTo(0, 40);
				await new Promise((resolve) => requestAnimationFrame(resolve));
				positions.push(
					document.querySelector(".chat-bar").getBoundingClientRect().top,
				);
			}
			return positions;
		});
		assert.deepEqual(tops, [62, 62, 62, 62]);
	}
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
	const [picker] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.click("#composer .attach"),
	]);
	assert.equal(picker.isMultiple(), true);
	assert.equal(await picker.element().getAttribute("accept"), null);
	await picker.setFiles([file("Lake"), file("Peak"), file("City")]);
	await page.locator(".preview button:not(.inspect)").nth(1).click();
	await page.locator("[name=attachment]").setInputFiles([file("Dawn")]);
	await page
		.locator(".inspect img")
		.first()
		.evaluate((img) => img.decode());
	await page.locator(".inspect").first().click();
	await page.locator(".image-view button").click();
	await page.fill("#composer textarea", "Quale copertina useresti?");
	if (dir) await page.screenshot({ path: `${dir}/attachments.png` });
	await page.click(".send");
	await page.waitForFunction(() =>
		document.querySelector("#status").textContent.includes("Retry upload"),
	);
	assert.equal(await page.locator(".preview").count(), 3);
	if (standalone)
		assert.equal(
			await page
				.locator(".chat-bar")
				.evaluate((el) => el.getBoundingClientRect().top),
			62,
		);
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
	await page
		.locator(".sent-photos img")
		.first()
		.evaluate((img) => img.decode());
	assert.equal(await page.locator(".sent-photos img").count(), 3);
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
	const append = (text) =>
		sock.send(
			JSON.stringify({
				delta: { type: "text", itemId: "answer", append: text },
			}),
		);
	append(
		"\n\n**Fonti** [Direttiva](https://eur-lex.europa.eu/example(1))\n\n| Foto | Scelta |\n| --- | --- |\n| Lago | No |\n",
	);
	await page.waitForSelector(".reply td");
	const firstCell = await page.locator(".reply td").first().elementHandle();
	append("| Città | **Sì** |");
	await page.waitForSelector(".reply td b");
	assert(await firstCell.evaluate((el) => el.isConnected));
	assert.equal(
		await page.locator(".reply a").getAttribute("href"),
		"https://eur-lex.europa.eu/example(1)",
	);
	if (dir) await page.screenshot({ path: `${dir}/live.png` });
	append("\n");
	await page.evaluate(
		() => (document.querySelector("#chat-scroll").scrollTop = 10),
	);
	await page.waitForSelector("#latest");
	assert(
		await page.evaluate(() => {
			const controls = Array.from(
				document.querySelectorAll(".turn-line button"),
			)
				.filter((b) => b.offsetWidth)
				.map((b) => b.getBoundingClientRect());
			const input = document
				.querySelector("#composer .composer-row")
				.getBoundingClientRect();
			return (
				controls.length >= 3 &&
				controls.every(
					(b, i) =>
						b.left >= 0 &&
						b.right <= innerWidth &&
						b.bottom < input.top &&
						(!i || b.left >= controls[i - 1].right),
				)
			);
		}),
	);
	if (dir) await page.screenshot({ path: `${dir}/controls.png` });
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
	await page
		.locator(".sent-photos img")
		.first()
		.evaluate((img) => img.decode());
	await page.locator(".sent-photos button").first().click();
	await page.locator(".image-view img").evaluate((img) => img.decode());
	await page.locator(".image-view button").click();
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
	await page.click("#chat-actions");
	await page.getByText("Project folders", { exact: true }).click();
	await page.getByText("Add folder", { exact: true }).click();
	await page.getByText("Use this folder").click();
	await page
		.locator("#sheet .group")
		.getByText("/home/dev/Design", { exact: true })
		.waitFor();
	assert.equal(await page.locator(".folder-toggle input").count(), 1);
	await capture("folders");
	await page.locator(".folder-toggle input").click();
	await page.waitForSelector(".folder-toggle input:not(:checked)");
	await page.click(".sheet-head button");
	await page.fill("#composer textarea", "Review @brief");
	await page
		.locator("#commands button")
		.filter({ hasText: "brief.txt" })
		.click();
	assert.equal(
		await page.inputValue("#composer textarea"),
		"Review /home/dev/Design/brief.txt ",
	);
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
	await page.getByLabel("Repository", { exact: true }).selectOption("lib-work");
	await page.waitForFunction(
		() =>
			document.querySelector('[aria-label="Repository"]')?.value === "lib-work",
	);
	await page
		.locator(".code-change summary")
		.filter({ hasText: "title.js" })
		.click();
	await page.waitForSelector(".code-change pre .addition");
	assert.equal(patchWorkspace, "lib-work");
	await capture("diff");
	await page.click(".sheet-head button");
	const approval = {
		id: "ask",
		kind: "approval_request",
		title: "Update the travel page",
		status: "pending",
		form: {
			message: "Where should I use the new cover?",
			fields: [
				{
					id: "placement",
					title: "Placement",
					input: "single",
					required: true,
					options: [
						{ value: "home", label: "Homepage" },
						{ value: "album", label: "Trip album" },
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
	await page.getByLabel("Homepage").check();
	await capture("approval");
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/respond")),
		page.click(".questions [type=submit]"),
	]);
	assert.deepEqual(answer.decision, {
		type: "form",
		values: { placement: "home" },
	});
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
	const mixed = [
		{
			name: "Guida.pdf",
			mimeType: "application/pdf",
			buffer: Buffer.from("%PDF-1.7"),
		},
		{
			name: "Foto.zip",
			mimeType: "application/zip",
			buffer: Buffer.from([80, 75, 3, 4, 0, 255]),
		},
		{ name: "cover.ts", mimeType: "", buffer: Buffer.from("export default 1") },
		{
			name: "Foto.heic",
			mimeType: "image/heic",
			buffer: Buffer.from("undecodable HEIC"),
		},
		file("Lake"),
	];
	const [firstPick] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.click("#launcher .attach"),
	]);
	assert.equal(await firstPick.element().getAttribute("accept"), null);
	await firstPick.setFiles([
		...mixed,
		{ name: "empty", mimeType: "", buffer: Buffer.alloc(0) },
	]);
	assert.match(await page.textContent("#launch-error"), /empty/);
	assert.equal(
		await page.locator("#first-previews .preview").count(),
		mixed.length,
	);
	assert.equal(await page.textContent("#new"), "Start and send");
	await page.getByLabel("Remove Foto.zip").click();
	await page.locator("[name=first-attachment]").setInputFiles(mixed[1]);
	await page.fill("#first-message", "Update the cover");
	await page.locator("#first-previews").evaluate((tray) => {
		tray.scrollLeft = 0;
	});
	await capture("first-files");
	await page.click("#new");
	await page.waitForFunction(
		() => document.querySelector("#session").value === "session-4",
	);
	await waitFor("Connected");
	assert.equal(send.sessionId, "session-4");
	assert.equal(send.content[0].text, "Update the cover");
	assert.deepEqual(
		send.content.slice(1).map((part) => part.name),
		["Guida.pdf", "cover.ts", "Foto.heic", "Lake.png", "Foto.zip"],
	);
	for (const file of mixed) assert.deepEqual(bytes.get(file.name), file.buffer);
	assert.equal(
		send.content.find((part) => part.name === "Foto.heic").mimeType,
		"application/octet-stream",
	);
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
	await page
		.locator("[name=attachment]")
		.setInputFiles([mixed[4], mixed[0], mixed[1]]);
	await page.locator("#previews").evaluate((tray) => {
		tray.scrollLeft = 0;
	});
	await page
		.locator("#previews img")
		.first()
		.evaluate((img) => img.decode());
	assert.doesNotMatch(await page.innerText("#welcome"), /null|undefined/);
	await capture("mixed-files");
	await page.fill("#composer textarea", "Check the links too");
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/send")),
		page.click(".send"),
	]);
	assert.equal(send.softSteer.expectedTurnId, "live-followup");
	assert.deepEqual(
		send.content.slice(1).map((part) => part.name),
		["Lake.png", "Guida.pdf", "Foto.zip"],
	);
	await page.click("#follow-up");
	await page.locator("[name=attachment]").setInputFiles({
		name: "LICENSE",
		mimeType: "",
		buffer: Buffer.from("sample"),
	});
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/send")),
		page.click(".send"),
	]);
	assert.equal(send.softSteer, undefined);
	assert.equal(send.content.length, 1);
	assert.equal(send.content[0].name, "LICENSE");
	assert.equal(send.content[0].mimeType, "application/octet-stream");
	const large = Buffer.alloc(2.25 * pieceBytes, "0123456789abcdefg");
	await page.locator("[name=attachment]").setInputFiles({
		name: "export.csv",
		mimeType: "text/csv",
		buffer: large,
	});
	await page.evaluate(() => {
		const label = document.querySelector("#turn-label");
		window.labels = new Set();
		new MutationObserver(() => labels.add(label.textContent)).observe(label, {
			childList: true,
			characterData: true,
			subtree: true,
		});
	});
	await page.click(".send");
	await page.waitForFunction(() =>
		document.querySelector("#status").textContent.includes("Retry piece"),
	);
	assert.equal(await page.locator(".preview").count(), 1);
	await Promise.all([
		page.waitForResponse((response) => response.url().endsWith("/send")),
		page.click(".send"),
	]);
	assert.deepEqual(
		pieces.map((piece) => piece.offset / pieceBytes),
		[0, 1, 1, 2],
	);
	assert(
		Buffer.concat(
			[0, 2, 3].map((i) => Buffer.from(pieces[i].data, "base64")),
		).equals(large),
	);
	assert.equal(send.content[0].name, "export.csv");
	const labels = await page.evaluate(() => [...window.labels]);
	assert(labels.includes("Uploading 1 of 1… 44%"), labels.join(" | "));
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
	await page.click("#open-navigation");
	await page.click("#add-workspace");
	const sheet = page.locator("#sheet");
	await sheet.getByText("New project", { exact: true }).click();
	await sheet.getByRole("button", { name: "Browse folders" }).click();
	for (const name of ["web", "api", "Design notes"])
		await sheet
			.getByRole("checkbox", { name: `/home/dev/projects/${name}` })
			.check();
	await sheet.getByText("Main folder · /home/dev/projects/web").waitFor();
	await sheet.getByText("Add folders (3)").click();
	const primary = sheet.locator(".project-draft .current");
	await primary.getByText("web", { exact: true }).waitFor();
	assert.equal(draftGroup, undefined);
	await capture("new-project");
	await sheet.getByText("Make primary").first().click();
	await primary.getByText("api", { exact: true }).waitFor();
	await sheet
		.getByRole("button", { name: "Remove /home/dev/projects/api" })
		.click();
	await primary.getByText("web", { exact: true }).waitFor();
	await sheet.getByText("Create project", { exact: true }).click();
	await page.waitForSelector("#launcher");
	assert.deepEqual(draftGroup, {
		name: "web",
		primaryPath: "/home/dev/projects/web",
		folders: ["/home/dev/projects/Design notes"],
		initIfNeeded: true,
	});
	await page.click("#close-launch");

	chats.push({
		sessionId: "limited",
		scopeId: "second",
		title: "Weekly report",
		harness: "claude-acp",
		live: true,
		status: "idle",
		harnessSessionId: "limited-native",
	});
	await page.click("#open-navigation");
	await page.fill("#find-chat", "Weekly");
	await page.click("#chat-list button");
	const notice = page.locator("#recovery");
	const emit = (event) => sock.send(JSON.stringify(env(event)));
	await notice.getByText("5-hour limit reached").waitFor();
	await waitFor("Usage limit reached");
	await page.getByText("Stopped by the usage limit").waitFor();
	assert.equal(await page.getByText("Internal error").count(), 0);
	await capture("limit");
	await notice.getByRole("button", { name: "Resume at reset" }).click();
	emit({
		type: "session",
		session: {
			...limited,
			usageLimit: { ...limited.usageLimit, resumeAtReset: true },
		},
	});
	await notice.getByText("Resuming at reset").waitFor();
	assert.equal(limitAnswer.action, "resume_at_reset");
	emit({ type: "session", session: limited });
	await notice.getByRole("button", { name: "Switch account" }).click();
	await sheet.getByText("12% used").waitFor();
	assert.equal(await sheet.getByText("Shared").count(), 0);
	await capture("limit-accounts");
	await sheet.getByRole("button", { name: "Work" }).click();
	await page.waitForSelector("#sheet", { state: "hidden" });
	emit({ type: "session", session: { status: "idle", harness: "claude-acp" } });
	emit(stopped({ message: "The process exited", kind: "session_lost" }));
	await notice.getByText("The agent lost this conversation").waitFor();
	assert.deepEqual(switched, {
		sessionId: "limited",
		hitAtMs: 7,
		key: "local:/work",
	});
	await capture("lost");
	await notice.getByRole("button", { name: "Continue" }).click();
	await page.waitForFunction(
		() => document.querySelector("#session").value === "session-recovered",
	);
	assert.deepEqual(recovered.content, asked.item.content);
	assert.equal(recovered.workspaceId, "second");
	assert.deepEqual(recovered.cursor, { epoch: 1, seq });
	await waitFor("Connected");
	assert.equal(await notice.isHidden(), true);
	emit({ type: "session", session: { status: "idle", harness: "claude-acp" } });
	emit(
		stopped({
			message: "Authentication required",
			kind: "auth",
			loginCommand:
				"CLAUDE_CONFIG_DIR='/home/dev/.claude-work' claude auth login",
		}),
	);
	await notice.getByText("Sign in to Claude Code").waitFor();
	await notice.getByText("claude auth login").waitFor();
	await capture("signed-out");
	await notice.getByRole("button", { name: "Dismiss" }).click();
	assert.equal(await notice.isHidden(), true);
	assert.deepEqual(errors, []);
	console.log("PASS", uploads, history);
} finally {
	await browser.close();
}
