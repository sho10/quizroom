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
export const maxAnswerLength = 200;
export const maxAcceptedAnswers = 10;
export type Submission = number | number[] | string;
export function validAnswerText(value: string) {
	return (
		value.length <= maxAnswerLength &&
		value.trim().length > 0 &&
		!/[\u0000\uD800-\uDFFF]/u.test(value)
	);
}
export const trueFalseOptions = [
	{ en: "True", ja: "正しい" },
	{ en: "False", ja: "誤り" },
];
export interface Question {
	// Older quizzes and room snapshots omit the type.
	type?: (typeof questionTypes)[number];
	id: string;
	text: LocalText;
	options: LocalText[];
	acceptedAnswers?: string[];
	correctIndex?: number;
	correctIndices?: number[];
	seconds: number;
	points: number;
	speedBonus: number;
}
export interface QuizInput {
	title: LocalText;
	branding: { name: string; accent: string; logo?: string };
	questions: Question[];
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
	question?: Omit<Question, "correctIndex" | "correctIndices" | "acceptedAnswers">;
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
