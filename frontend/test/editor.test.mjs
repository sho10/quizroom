import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { syntheticImage, quiz } from "../../backend/test/fixture.ts";

test("editor uploads, preserves, replaces and removes question images", async () => {
	const { window } = new JSDOM("<main></main>");
	Object.assign(globalThis, {
		window,
		document: window.document,
		Image: window.Image,
		FileReader: window.FileReader,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	// jsdom has no raster decoder. Backend tests exercise real decoding.
	window.Image.prototype.decode = async () => {};
	const { createRoot } = await import("react-dom/client");
	const { Editor } = await import("../src/Editor.tsx");
	const root = createRoot(document.querySelector("main"));
	await act(() => root.render(createElement(Editor, { initial: quiz, t: (en) => en })));
	const panel = document.querySelector(".question-editor");
	const preview = () => panel.querySelector("img")?.src;
	const upload = async (url, type) => {
		const input = panel.querySelector("input[type=file]");
		const file = new window.File([Buffer.from(url.split(",")[1], "base64")], "synthetic", {
			type,
		});
		Object.defineProperty(input, "files", { configurable: true, value: [file] });
		await act(async () => {
			input.dispatchEvent(new window.Event("change", { bubbles: true }));
			await new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
		});
	};
	const png = await syntheticImage("png"),
		jpeg = await syntheticImage("jpeg");
	assert.equal(preview(), undefined);
	await upload(png, "image/png");
	assert.equal(preview(), png);
	for (const value of [
		"trueFalse",
		"freeText",
		"ai",
		"exact",
		"multipleSelection",
		"multipleChoice",
	]) {
		const select = Array.from(panel.querySelectorAll("select")).find((el) =>
			el.querySelector('option[value="' + value + '"]'),
		);
		await act(() => {
			select.value = value;
			select.dispatchEvent(new window.Event("change", { bubbles: true }));
		});
		assert.equal(preview(), png);
	}
	await upload(jpeg, "image/jpeg");
	assert.equal(preview(), jpeg);
	await upload(png, "image/jpeg");
	assert.equal(preview(), jpeg);
	await upload("data:image/png;base64," + Buffer.alloc(512001).toString("base64"), "image/png");
	assert.equal(preview(), jpeg);
	await upload(png, "image/webp");
	assert.equal(preview(), jpeg);
	await act(() =>
		Array.from(panel.querySelectorAll("button"))
			.find((b) => b.textContent === "Remove image")
			.click(),
	);
	assert.equal(preview(), undefined);
	await act(() => root.unmount());
	window.close();
});

test("shuffle controls default off and save independently on create and edit", async (t) => {
	const { window } = new JSDOM("<main></main>");
	Object.assign(globalThis, {
		window,
		document: window.document,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	const { createRoot } = await import("react-dom/client");
	const { Editor } = await import("../src/Editor.tsx");
	const root = createRoot(document.querySelector("main"));
	t.after(async () => {
		await act(() => root.unmount());
		window.close();
	});
	const requests = [];
	t.mock.method(globalThis, "fetch", async (_, request) => {
		requests.push([request.method, JSON.parse(request.body)]);
		return Response.json({});
	});
	async function open(initial, id) {
		await act(() =>
			root.render(
				createElement(Editor, {
					key: id ?? "new",
					id,
					initial,
					t: (en) => en,
					onSaved: () => {},
				}),
			),
		);
		return [...document.querySelectorAll("label")]
			.filter((label) => label.textContent.startsWith("Shuffle "))
			.map((label) => label.querySelector("input"));
	}
	const save = () =>
		act(async () => {
			document
				.querySelector("form")
				.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
		});
	const controls = await open(quiz);
	assert.deepEqual(
		controls.map((c) => c.checked),
		[false, false],
	);
	await act(() => controls[0].click());
	await save();
	const created = { ...quiz, shuffleQuestions: true, shuffleAnswers: false };
	assert.deepEqual(requests[0], ["POST", created]);
	const edit = await open(created, "saved");
	assert.deepEqual(
		edit.map((c) => c.checked),
		[true, false],
	);
	await act(() => edit[1].click());
	await act(() => edit[0].click());
	await save();
	assert.deepEqual(requests[1], [
		"PUT",
		{ ...quiz, shuffleQuestions: false, shuffleAnswers: true },
	]);
});
