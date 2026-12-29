import type { QuizInput, Question } from "../../shared/types.js";
export function uid() {
	// getRandomValues remains available on HTTP LAN origins unlike randomUUID.
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6] & 15) | 64;
	bytes[8] = (bytes[8] & 63) | 128;
	const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
	return (
		hex.slice(0, 8) +
		"-" +
		hex.slice(8, 12) +
		"-" +
		hex.slice(12, 16) +
		"-" +
		hex.slice(16, 20) +
		"-" +
		hex.slice(20)
	);
}
export const blankQuestion = (): Question => ({
	id: uid(),
	type: "multipleChoice",
	text: { en: "", ja: "" },
	options: [
		{ en: "", ja: "" },
		{ en: "", ja: "" },
		{ en: "", ja: "" },
		{ en: "", ja: "" },
	],
	correctIndex: 0,
	seconds: 20,
	points: 1000,
	speedBonus: 500,
});
export const blankQuiz = (): QuizInput => ({
	title: { en: "", ja: "" },
	branding: { name: "", accent: "#3659c9" },
	questions: [blankQuestion()],
});
export const demoQuiz = (): QuizInput => ({
	title: { en: "Around the world", ja: "世界をめぐるクイズ" },
	branding: { name: "", accent: "#3659c9" },
	questions: [
		{
			id: uid(),
			text: { en: "Which city is the capital of Japan?", ja: "日本の首都はどこですか？" },
			options: [
				{ en: "Kyoto", ja: "京都" },
				{ en: "Tokyo", ja: "東京" },
				{ en: "Osaka", ja: "大阪" },
				{ en: "Sapporo", ja: "札幌" },
			],
			correctIndex: 1,
			seconds: 20,
			points: 1000,
			speedBonus: 500,
		},
		{
			id: uid(),
			text: {
				en: "Which ocean lies between Australia and Africa?",
				ja: "オーストラリアとアフリカの間にある海は？",
			},
			options: [
				{ en: "Atlantic", ja: "大西洋" },
				{ en: "Pacific", ja: "太平洋" },
				{ en: "Indian", ja: "インド洋" },
				{ en: "Arctic", ja: "北極海" },
			],
			correctIndex: 2,
			seconds: 20,
			points: 1000,
			speedBonus: 500,
		},
		{
			id: uid(),
			text: {
				en: "How many sides does a hexagon have?",
				ja: "六角形には辺がいくつありますか？",
			},
			options: [
				{ en: "Five", ja: "5" },
				{ en: "Six", ja: "6" },
				{ en: "Seven", ja: "7" },
				{ en: "Eight", ja: "8" },
			],
			correctIndex: 1,
			seconds: 15,
			points: 1000,
			speedBonus: 500,
		},
	],
});
