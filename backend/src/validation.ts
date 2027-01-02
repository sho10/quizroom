import { questionImage } from "./question-image.js";
import { z } from "zod";
import {
	validAnswerText,
	maxAcceptedAnswers,
	validWrittenText,
	gradingModes,
	maxReferenceLength,
	maxCriteriaLength,
	questionTypes,
	trueFalseOptions,
} from "../../shared/types.js";
const written = z.string().refine(validAnswerText, "Invalid written answer");
const index = z.number().int().min(0).max(5);
const indices = z
	.array(index)
	.max(6)
	.refine((values) => new Set(values).size === values.length, "Duplicate option");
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
		shuffleQuestions: z.boolean().default(false),
		shuffleAnswers: z.boolean().default(false),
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
						type: z.enum(questionTypes).default("multipleChoice"),
						text: text(500),
						image: questionImage.optional(),
						options: z.array(text(200)).max(6).default([]),
						gradingMode: z.enum(gradingModes).optional(),
						referenceAnswer: z
							.string()
							.refine(
								(value) => validWrittenText(value, maxReferenceLength),
								"Invalid reference answer",
							)
							.optional(),
						gradingCriteria: z
							.string()
							.max(maxCriteriaLength)
							.refine(
								(value) =>
									!value.trim() || validWrittenText(value, maxCriteriaLength),
								"Invalid grading criteria",
							)
							.optional(),
						acceptedAnswers: z.array(written).max(maxAcceptedAnswers).optional(),
						correctIndex: index.optional(),
						correctIndices: indices.optional(),
						seconds: z.number().int().min(5).max(180),
						points: z.number().int().min(1).max(10000),
						speedBonus: z.number().int().min(0).max(10000),
					})
					.strict()
					.refine((q) => {
						if (q.type !== "freeText")
							return (
								q.gradingMode === undefined &&
								q.referenceAnswer === undefined &&
								q.gradingCriteria === undefined &&
								q.acceptedAnswers === undefined
							);
						if (q.gradingMode === "ai") return q.referenceAnswer !== undefined;
						return (
							q.referenceAnswer === undefined &&
							q.gradingCriteria === undefined &&
							!!q.acceptedAnswers?.length
						);
					}, "Free Text requires accepted answers for Exact Match or a reference answer for AI-Assisted Grading")
					.refine((q) => {
						if (q.type === "freeText")
							return (
								!q.options.length &&
								q.correctIndex === undefined &&
								q.correctIndices === undefined
							);
						if (q.options.length < 2) return false;
						return q.type === "multipleSelection"
							? q.correctIndex === undefined &&
									!!q.correctIndices &&
									q.correctIndices.length >= 2 &&
									q.correctIndices.every((i) => i < q.options.length)
							: q.correctIndices === undefined &&
									q.correctIndex !== undefined &&
									q.correctIndex < q.options.length;
					}, "Select valid correct answers (at least two for Multiple Selection)")
					.refine(
						(q) =>
							q.type !== "trueFalse" ||
							(q.options.length === 2 &&
								trueFalseOptions.every(
									(o, i) =>
										q.options[i]?.en === o.en &&
										(q.options[i].ja === undefined || q.options[i].ja === o.ja),
								)),
						"True/False options must be True followed by False",
					)
					.transform((q) => {
						if (q.type === "freeText")
							return { ...q, gradingMode: q.gradingMode ?? ("exact" as const) };
						if (q.type === "trueFalse")
							return { ...q, options: structuredClone(trueFalseOptions) };
						return q;
					}),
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
	.object({ questionId: z.string().uuid(), option: z.union([index, indices.min(1), written]) })
	.strict();
export const actionSchema = z.enum(["start", "close", "reveal", "next", "toggleLeaderboard"]);
