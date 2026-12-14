// Local browser smoke test. All requests and agent events stay in this process.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(
	new URL("../../../apps/storybook/package.json", import.meta.url),
)("playwright");
const dir = process.argv[2];
const runtime = fileURLToPath(new URL("./runtime/", import.meta.url));
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
	const page = await browser.newPage({
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
		colorScheme: "dark",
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
		if (path === "/workspaces") response = [{ id: "work", name: "Partenze" }];
		if (path === "/chats")
			response = [
				{
					sessionId,
					title: "Foto di copertina",
					harness: "codex-acp",
					live: true,
				},
				{
					sessionId: "other",
					title: "Other",
					harness: "claude-acp",
					live: true,
				},
			];
		if (path === "/history") {
			history++;
			response = {
				ok: true,
				envelopes: Array.from({ length: 200 }, (_, i) =>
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
	await page.fill("textarea", "Quale copertina useresti?");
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
	await page.fill("textarea", "My draft");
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
	assert.equal(await page.inputValue("textarea"), "");
	await page.evaluate(() => {
		const e = document.querySelector("#session");
		e.value = "demo";
		e.dispatchEvent(new Event("change"));
	});
	await waitFor("Connected");
	assert.equal(await page.inputValue("textarea"), "My draft");
	assert.deepEqual(errors, []);
	console.log("PASS", uploads, history);
} finally {
	await browser.close();
}
