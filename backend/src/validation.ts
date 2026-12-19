import { z } from "zod";
const text = (max: number) =>
	z
		.object({
			en: z.string().trim().min(1).max(max),
			ja: z.string().trim().max(max).optional(),
		})
		.strict();
export const quizSchema = z
	.object({
		title: text(120),
		branding: z
			.object({
				name: z.string().trim().max(60),
				accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
				logo: z
					.string()
					.max(180000)
					.regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
					.optional(),
			})
			.strict(),
		questions: z
			.array(
				z
					.object({
						id: z.string().uuid(),
						text: text(500),
						options: z.array(text(200)).min(2).max(6),
						correctIndex: z.number().int().min(0).max(5),
						seconds: z.number().int().min(5).max(180),
						points: z.number().int().min(1).max(10000),
						speedBonus: z.number().int().min(0).max(10000),
					})
					.strict()
					.refine(
						(q) => q.correctIndex < q.options.length,
						"Correct answer is out of range",
					),
			)
			.min(1)
			.max(40),
	})
	.strict()
	.refine(
		(q) => new Set(q.questions.map((x) => x.id)).size === q.questions.length,
		"Question IDs must be unique",
	);
export const codeSchema = z
	.string()
	.trim()
	.toUpperCase()
	.regex(/^[A-HJ-NP-Z2-9]{6}$/);
export const guestSchema = z.object({ name: z.string().trim().min(1).max(30) }).strict();
export const answerSchema = z
	.object({ questionId: z.string().uuid(), option: z.number().int().min(0).max(5) })
	.strict();
export const actionSchema = z.enum(["start", "close", "reveal", "next", "toggleLeaderboard"]);
