import { createHash, randomBytes, randomUUID, randomInt, timingSafeEqual } from "node:crypto";
import { hasAiGrading, validAnswerText, type Submission } from "../../shared/types.js";
import type {
	Analytics,
	HostAction,
	Phase,
	QuizInput,
	RoomSummary,
	RoomView,
} from "../../shared/types.js";

export class DomainError extends Error {
	constructor(
		message: string,
		public status = 400,
	) {
		super(message);
	}
}
export interface Player {
	id: string;
	name: string;
	tokenHash: string;
}
export interface Answer {
	playerId: string;
	questionId: string;
	option: Submission;
	responseMs: number;
	points: number;
}
export interface Room {
	code: string;
	quiz: QuizInput;
	phase: Phase;
	showLeaderboard?: boolean;
	index: number;
	version: number;
	openedAt: number | null;
	deadline: number | null;
	createdAt: number;
	players: Player[];
	answers: Answer[];
}
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function roomCode() {
	return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
}
export function hash(value: string) {
	return createHash("sha256").update(value).digest("hex");
}
export function equal(a: string, b: string) {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}
function assertLaunchable(quiz: QuizInput) {
	if (hasAiGrading(quiz))
		throw new DomainError(
			"AI-assisted grading is not available yet. Switch all AI-assisted questions to Exact Match before hosting.",
			409,
		);
}
type RandomIndex = (exclusiveMax: number) => number;

// Fisher–Yates on the session's private copy.
function shuffle<T>(items: T[], pick: RandomIndex) {
	for (let i = items.length - 1; i > 0; i--) {
		const j = pick(i + 1);
		[items[i], items[j]] = [items[j], items[i]];
	}
}

export function newRoom(
	code: string,
	quiz: QuizInput,
	now = Date.now(),
	pick: RandomIndex = randomInt,
): Room {
	assertLaunchable(quiz);
	const snapshot = structuredClone(quiz);
	if (snapshot.shuffleQuestions) shuffle(snapshot.questions, pick);
	if (snapshot.shuffleAnswers) {
		for (const q of snapshot.questions) {
			if (q.type === "trueFalse" || q.type === "freeText") continue;
			// Each displayed position points back to its original option, even for identical labels.
			const order = Array.from(q.options.keys());
			shuffle(order, pick);
			q.options = order.map((original) => q.options[original]);
			if (q.correctIndex !== undefined) q.correctIndex = order.indexOf(q.correctIndex);
			if (q.correctIndices)
				q.correctIndices = q.correctIndices.map((original) => order.indexOf(original));
		}
	}
	return {
		code,
		quiz: snapshot,
		phase: "lobby",
		index: -1,
		version: 0,
		showLeaderboard: false,
		openedAt: null,
		deadline: null,
		createdAt: now,
		players: [],
		answers: [],
	};
}
export function addPlayer(room: Room, name: string) {
	if (room.phase !== "lobby") throw new DomainError("The quiz has already started.", 409);
	if (room.players.length >= 100) throw new DomainError("This room is full.", 409);
	if (room.players.some((p) => p.name.toLowerCase() === name.toLowerCase()))
		throw new DomainError("That name is already in use.", 409);
	const token = randomBytes(32).toString("hex");
	const player: Player = { id: randomUUID(), name, tokenHash: hash(token) };
	room.players.push(player);
	room.version++;
	return { token, id: player.id };
}
export function findPlayer(room: Room, token: string): Player {
	if (!/^[a-f0-9]{64}$/.test(token)) throw new DomainError("Invalid participant session.", 401);
	const digest = hash(token);
	const player = room.players.find((p) => equal(p.tokenHash, digest));
	if (!player) throw new DomainError("Invalid participant session.", 401);
	return player;
}
export function expire(room: Room, now: number): boolean {
	if (room.phase !== "question" || room.deadline === null || now < room.deadline) return false;
	room.phase = "closed";
	room.version++;
	return true;
}
function openQuestion(room: Room, index: number, now: number) {
	room.index = index;
	room.phase = "question";
	room.openedAt = now;
	room.deadline = now + room.quiz.questions[index].seconds * 1000;
}
export function hostAction(room: Room, action: HostAction, expectedVersion: number, now: number) {
	expire(room, now);
	if (room.version !== expectedVersion)
		throw new DomainError("The room changed. Wait for the updated view and try again.", 409);
	if (action === "start" && room.phase === "lobby") {
		assertLaunchable(room.quiz);
		if (!room.players.length) throw new DomainError("At least one participant must join.", 409);
		openQuestion(room, 0, now);
	} else if (action === "close" && room.phase === "question") {
		room.phase = "closed";
	} else if (action === "reveal" && room.phase === "closed") {
		room.phase = "reveal";
	} else if (action === "toggleLeaderboard" && room.phase === "reveal") {
		room.showLeaderboard = !room.showLeaderboard;
	} else if (action === "next" && room.phase === "reveal") {
		room.showLeaderboard = false;
		if (room.index + 1 === room.quiz.questions.length) {
			room.phase = "finished";
			room.deadline = null;
		} else openQuestion(room, room.index + 1, now);
	} else throw new DomainError("Action is not available in this phase.", 409);
	room.version++;
}
function normalizeAnswer(text: string) {
	return text.trim().normalize("NFC").toLowerCase().normalize("NFC");
}
function matches(a: Answer["option"], b: Answer["option"] | undefined) {
	if (!Array.isArray(a)) return a === b;
	return Array.isArray(b) && a.length === b.length && a.every((i) => b.includes(i));
}
function distribution(question: QuizInput["questions"][number], answers: Answer[]) {
	const counts = question.options.map(() => 0);
	for (const { option } of answers) {
		if (typeof option === "string") continue;
		for (const i of Array.isArray(option) ? option : [option]) counts[i]++;
	}
	return counts;
}
export function submitAnswer(
	room: Room,
	playerId: string,
	questionId: string,
	option: Submission,
	now: number,
) {
	if (!room.players.some((p) => p.id === playerId))
		throw new DomainError("Unknown participant.", 403);
	if (Array.isArray(option)) {
		if (!option.length || new Set(option).size !== option.length)
			throw new DomainError("Invalid selection.");
		option = [...option];
	}
	const existing = room.answers.find(
		(a) => a.playerId === playerId && a.questionId === questionId,
	);
	if (existing) {
		if (!matches(option, existing.option))
			throw new DomainError("An answer has already been submitted.", 409);
		return false; // idempotent retry
	}
	const question = room.quiz.questions[room.index];
	if (
		room.phase !== "question" ||
		!question ||
		question.id !== questionId ||
		room.deadline === null ||
		room.openedAt === null ||
		now >= room.deadline
	)
		throw new DomainError("This question is no longer accepting answers.", 409);
	let correct: boolean;
	if (question.type === "freeText") {
		if (typeof option !== "string" || !validAnswerText(option))
			throw new DomainError("Invalid written answer.");
		const normalized = normalizeAnswer(option);
		correct =
			question.acceptedAnswers?.some((value) => normalizeAnswer(value) === normalized) ??
			false;
	} else {
		if (typeof option === "string") throw new DomainError("Invalid answer option.");
		const selected = Array.isArray(option) ? option : [option];
		if (
			(question.type === "multipleSelection") !== Array.isArray(option) ||
			selected.some((i) => !Number.isInteger(i) || i < 0 || i >= question.options.length)
		)
			throw new DomainError("Invalid answer option.");
		correct = matches(option, question.correctIndices ?? question.correctIndex);
	}
	const responseMs = Math.max(0, now - room.openedAt);
	const remaining = Math.max(0, 1 - responseMs / (question.seconds * 1000));
	const points = correct ? question.points + Math.floor(question.speedBonus * remaining) : 0;
	room.answers.push({ playerId, questionId, option, responseMs, points });
	room.version++;
	return true;
}
function totals(room: Room, includeCurrent: boolean) {
	const visibleQuestions = new Set(
		room.quiz.questions
			.slice(0, includeCurrent ? room.index + 1 : Math.max(0, room.index))
			.map((q) => q.id),
	);
	const scores = new Map(room.players.map((p) => [p.id, 0]));
	for (const answer of room.answers)
		if (visibleQuestions.has(answer.questionId))
			scores.set(answer.playerId, (scores.get(answer.playerId) ?? 0) + answer.points);
	return room.players
		.map((p) => ({ id: p.id, name: p.name, score: scores.get(p.id) ?? 0 }))
		.sort(
			(a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
		);
}
export function view(room: Room, playerId?: string, now = Date.now()): RoomView {
	const reveal = room.phase === "reveal" || room.phase === "finished";
	const current = room.quiz.questions[room.index];
	const answers = room.answers.filter((a) => a.questionId === current?.id);
	const me = room.players.find((p) => p.id === playerId);
	const players = totals(room, reveal);
	const myAnswer = answers.find((a) => a.playerId === me?.id);
	// Explicit projection: no other answers, token hashes or future questions leave the server.
	const question =
		current && room.phase !== "finished"
			? {
					id: current.id,
					type: current.type ?? "multipleChoice",
					text: current.text,
					...(current.image && { image: current.image }),
					options: current.options,
					seconds: current.seconds,
					points: current.points,
					speedBonus: current.speedBonus,
				}
			: undefined;
	return {
		code: room.code,
		title: room.quiz.title,
		branding: room.quiz.branding,
		phase: room.phase,
		version: room.version,
		showLeaderboard: room.showLeaderboard ?? false,
		serverNow: now,
		index: room.index,
		questionCount: room.quiz.questions.length,
		deadline: room.phase === "question" ? room.deadline : null,
		players,
		answeredCount: answers.length,
		question,
		correctIndices: reveal && question ? current.correctIndices : undefined,
		correctIndex: reveal && question ? current.correctIndex : undefined,
		textReveal:
			reveal && question && current.type === "freeText"
				? {
						acceptedAnswers: current.acceptedAnswers ?? [],
						correct: answers.filter((a) => a.points > 0).length,
						incorrect: answers.filter((a) => a.points === 0).length,
					}
				: undefined,
		distribution:
			reveal && question && current.type !== "freeText"
				? distribution(current, answers)
				: undefined,
		me: me
			? {
					id: me.id,
					name: me.name,
					selected: myAnswer?.option,
					score: players.find((p) => p.id === me.id)?.score ?? 0,
					points: reveal ? myAnswer?.points : undefined,
				}
			: undefined,
	};
}
export function summary(room: Room): RoomSummary {
	return {
		code: room.code,
		title: room.quiz.title,
		phase: room.phase,
		participants: room.players.length,
		createdAt: new Date(room.createdAt).toISOString(),
	};
}
const mean = (answers: Answer[]) =>
	answers.length
		? Math.round(answers.reduce((sum, a) => sum + a.responseMs, 0) / answers.length)
		: null;
export function analytics(room: Room): Analytics {
	if (room.phase !== "finished")
		throw new DomainError("Analytics are available after the quiz finishes.", 409);
	const questions = room.quiz.questions.map((q) => {
		const answers = room.answers.filter((a) => a.questionId === q.id);
		return {
			id: q.id,
			text: q.text,
			answers: answers.length,
			correct: answers.filter((a) => a.points > 0).length,
			averageResponseMs: mean(answers),
			distribution: distribution(q, answers),
			responses:
				q.type === "freeText"
					? answers.flatMap((a) =>
							typeof a.option === "string"
								? [
										{
											playerId: a.playerId,
											text: a.option,
											correct: a.points > 0,
											responseMs: a.responseMs,
										},
									]
								: [],
						)
					: undefined,
		};
	});
	return {
		code: room.code,
		title: room.quiz.title,
		participants: room.players.length,
		answers: room.answers.length,
		accuracy: room.answers.length
			? questions.reduce((s, q) => s + q.correct, 0) / room.answers.length
			: 0,
		averageResponseMs: mean(room.answers),
		leaderboard: totals(room, true),
		questions,
	};
}
export function csvCell(value: string | number): string {
	let cell = String(value);
	if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(cell)) cell = "'" + cell;
	return '"' + cell.replaceAll('"', '""') + '"';
}
export function resultsCsv(room: Room): string {
	const stats = analytics(room);
	const written = room.quiz.questions.flatMap((q, i) =>
		q.type === "freeText" ? [{ id: q.id, column: `question_${i + 1}_text` }] : [],
	);
	const rows: (string | number)[][] = [
		[
			"participant",
			"score",
			"answered",
			"correct",
			"average_response_ms",
			...written.map((q) => q.column),
		],
	];
	for (const p of stats.leaderboard) {
		const answers = room.answers.filter((a) => a.playerId === p.id);
		const correct = answers.filter((a) => a.points > 0).length;
		rows.push([
			p.name,
			p.score,
			answers.length,
			correct,
			mean(answers) ?? "",
			...written.map((q) => {
				const value = answers.find((a) => a.questionId === q.id)?.option;
				return typeof value === "string" ? value : "";
			}),
		]);
	}
	return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
