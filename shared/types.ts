export type Language = "en" | "ja";
export interface LocalText {
	en: string;
	ja?: string;
}
export const questionTypes = [
	"multipleChoice",
	"trueFalse",
	"multipleSelection",
	"freeText",
] as const;
export const gradingModes = ["exact", "ai"] as const;
export const maxReferenceLength = 1000;
export const maxCriteriaLength = 2000;
export const maxAnswerLength = 200;
export const maxAcceptedAnswers = 10;
export type Submission = number | number[] | string;
export function validAnswerText(value: string) {
	return validWrittenText(value, maxAnswerLength);
}
export function validWrittenText(value: string, limit: number) {
	return (
		value.length <= limit && value.trim().length > 0 && !/[\u0000\uD800-\uDFFF]/u.test(value)
	);
}
export const trueFalseOptions = [
	{ en: "True", ja: "正しい" },
	{ en: "False", ja: "誤り" },
];
export interface FreeTextGrading {
	gradingMode?: (typeof gradingModes)[number];
	referenceAnswer?: string;
	gradingCriteria?: string;
	acceptedAnswers?: string[];
}
export const maxQuestionImageBytes = 500 * 1024;
export interface Question extends FreeTextGrading {
	image?: string;
	// Older quizzes and room snapshots omit the type.
	type?: (typeof questionTypes)[number];
	id: string;
	text: LocalText;
	options: LocalText[];
	correctIndex?: number;
	correctIndices?: number[];
	seconds: number;
	points: number;
	speedBonus: number;
}
export interface QuizInput {
	shuffleQuestions?: boolean;
	shuffleAnswers?: boolean;
	title: LocalText;
	branding: { name: string; accent: string; logo?: string };
	questions: Question[];
}
export function hasAiGrading(quiz: QuizInput) {
	return quiz.questions.some((q) => q.type === "freeText" && q.gradingMode === "ai");
}
export interface Quiz extends QuizInput {
	id: string;
	updatedAt: string;
}
export type Phase = "lobby" | "question" | "closed" | "reveal" | "finished";
export type HostAction = "start" | "close" | "reveal" | "next" | "toggleLeaderboard";
export interface PlayerScore {
	id: string;
	name: string;
	score: number;
}
export interface RoomView {
	code: string;
	title: LocalText;
	branding: QuizInput["branding"];
	phase: Phase;
	version: number;
	showLeaderboard: boolean;
	serverNow: number;
	index: number;
	questionCount: number;
	deadline: number | null;
	players: PlayerScore[];
	answeredCount: number;
	question?: Omit<Question, "correctIndex" | "correctIndices" | keyof FreeTextGrading>;
	correctIndex?: number;
	correctIndices?: number[];
	textReveal?: { acceptedAnswers: string[]; correct: number; incorrect: number };
	distribution?: number[];
	me?: { id: string; name: string; selected?: Submission; score: number; points?: number };
}
export interface RoomSummary {
	code: string;
	title: LocalText;
	phase: Phase;
	participants: number;
	createdAt: string;
}
export interface Analytics {
	code: string;
	title: LocalText;
	participants: number;
	answers: number;
	accuracy: number;
	averageResponseMs: number | null;
	leaderboard: PlayerScore[];
	questions: {
		id: string;
		text: LocalText;
		answers: number;
		correct: number;
		averageResponseMs: number | null;
		distribution: number[];
		responses?: { playerId: string; text: string; correct: boolean; responseMs: number }[];
	}[];
}
export interface GuestIdentity {
	code: string;
	token: string;
	name: string;
}
export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
