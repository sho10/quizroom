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
