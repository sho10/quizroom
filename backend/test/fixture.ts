import sharp from "sharp";
import type { QuizInput } from "../../shared/types.js";
export const quiz: QuizInput = {
	title: { en: "Test quiz", ja: "テスト" },
	branding: { name: "", accent: "#3659c9" },
	questions: [
		{
			id: "550e8400-e29b-41d4-a716-446655440000",
			text: { en: "2 + 2?", ja: "2 + 2 は？" },
			options: [{ en: "3" }, { en: "4" }],
			correctIndex: 1,
			seconds: 5,
			points: 1000,
			speedBonus: 500,
		},
		{
			id: "550e8400-e29b-41d4-a716-446655440001",
			text: { en: "3 + 3?" },
			options: [{ en: "6" }, { en: "7" }],
			correctIndex: 0,
			seconds: 5,
			points: 1000,
			speedBonus: 0,
		},
	],
};

export const multi: QuizInput["questions"][number] = {
	id: "550e8400-e29b-41d4-a716-446655440002",
	type: "multipleSelection",
	text: { en: "Which numbers are even?" },
	options: [{ en: "2" }, { en: "3" }, { en: "4" }],
	correctIndices: [0, 2],
	seconds: 5,
	points: 1000,
	speedBonus: 500,
};

export const free: QuizInput["questions"][number] = {
	id: "550e8400-e29b-41d4-a716-446655440003",
	type: "freeText",
	text: { en: "Coffee shop in one word", ja: "喫茶店をカタカナで" },
	options: [],
	acceptedAnswers: ["Café", "カフェ"],
	seconds: 5,
	points: 1000,
	speedBonus: 500,
};

export async function syntheticImage(format: "png" | "jpeg") {
	const bytes = await sharp({
		create: { width: 3, height: 2, channels: 3, background: "#225599" },
	})
		.toFormat(format)
		.toBuffer();
	return "data:image/" + format + ";base64," + bytes.toString("base64");
}
