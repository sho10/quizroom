import sharp from "sharp";
import { z } from "zod";
import { maxQuestionImageBytes } from "../../shared/types.js";

const png = Buffer.from("89504e470d0a1a0a", "hex");
const endPng = Buffer.from("0000000049454e44ae426082", "hex");
const invalid = "Expected a valid PNG or JPEG image uploaded from your device.";
const oversized = "Question images must be at most 500 KiB.";

export const questionImage = z.string().superRefine(async (url, ctx) => {
	const reject = (message: string) => ctx.addIssue({ code: "custom", message });
	const prefix = /^data:image\/(png|jpeg);base64,/.exec(url);
	if (!prefix) return reject(invalid);
	const encoded = url.slice(prefix[0].length);
	if (encoded.length > Math.ceil(maxQuestionImageBytes / 3) * 4) return reject(oversized);
	const bytes = Buffer.from(encoded, "base64");
	if (bytes.length > maxQuestionImageBytes) return reject(oversized);
	if (bytes.toString("base64") !== encoded) return reject(invalid);
	const matches =
		prefix[1] === "png"
			? bytes.subarray(0, 8).equals(png) && bytes.subarray(-12).equals(endPng)
			: bytes[0] === 255 &&
				bytes[1] === 216 &&
				bytes[2] === 255 &&
				bytes.at(-2) === 255 &&
				bytes.at(-1) === 217;
	if (!matches) return reject(invalid);
	try {
		// Force a full decode, including scanlines. Header inspection alone misses truncation.
		await sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning" }).stats();
	} catch {
		reject("Invalid PNG or JPEG, or image exceeds 16 megapixels.");
	}
});
