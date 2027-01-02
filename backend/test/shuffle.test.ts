import assert from "node:assert/strict";
import test from "node:test";
import { trueFalseOptions, type QuizInput } from "../../shared/types.js";
import {
	addPlayer,
	analytics,
	hostAction,
	newRoom,
	resultsCsv,
	submitAnswer,
	view,
} from "../src/domain.js";
import { quizSchema } from "../src/validation.js";
import { quiz, free, multi, syntheticImage } from "./fixture.js";

const first = () => 0;
const never = (): never => assert.fail("Unexpected random draw");

test("legacy and disabled settings preserve order without drawing random indexes", () => {
	const parsed = quizSchema.parse(quiz);
	assert.equal(parsed.shuffleQuestions, false);
	assert.equal(parsed.shuffleAnswers, false);
	for (const input of [quiz, parsed]) {
		const room = newRoom("ABCDEF", input, 0, never);
		assert.deepEqual(room.quiz, input);
		assert.notEqual(room.quiz.questions, input.questions);
	}
	for (const key of ["shuffleQuestions", "shuffleAnswers"])
		assert.equal(quizSchema.safeParse({ ...quiz, [key]: "false" }).success, false);
});

test("each room independently shuffles questions only when requested", () => {
	const input = { ...quiz, shuffleQuestions: true, questions: [...quiz.questions, multi, free] };
	const original = structuredClone(input);
	const [a, b, c, d] = original.questions;
	const bounds: number[] = [];
	const pick = (n: number) => {
		bounds.push(n);
		return 0;
	};
	const one = newRoom("ABCDEF", input, 0, pick);
	const two = newRoom("ABCDEG", input, 0, pick);
	assert.deepEqual(bounds, [4, 3, 2, 4, 3, 2]);
	assert.deepEqual(one.quiz.questions, [b, c, d, a]);
	assert.deepEqual(two.quiz.questions, one.quiz.questions);
	assert.notEqual(one.quiz.questions[0], two.quiz.questions[0]);
	assert.deepEqual(input, original);
});

test("answer shuffle uses original indexes, including legacy choices and repeated labels", async () => {
	const image = await syntheticImage("png");
	const choice = {
		...quiz.questions[0],
		image,
		options: [
			{ en: "Same", ja: "一" },
			{ en: "Same", ja: "二" },
		],
	};
	const binary = { ...quiz.questions[1], type: "trueFalse" as const, options: trueFalseOptions };
	const input = { ...quiz, shuffleAnswers: true, questions: [choice, binary, free, multi] };
	const original = structuredClone(input);
	const room = newRoom("ABCDEF", input, 0, first);
	const [a, b, c, d] = room.quiz.questions;
	assert.deepEqual(a, {
		...choice,
		options: [choice.options[1], choice.options[0]],
		correctIndex: 0,
	});
	assert.deepEqual(b, binary);
	assert.deepEqual(c, free);
	assert.deepEqual(d.options, [multi.options[1], multi.options[2], multi.options[0]]);
	assert.deepEqual(d.correctIndices, [2, 1]);
	assert.deepEqual(input, original);
});

test("combined shuffle keeps scoring, reveal, analytics and CSV tied to session order", () => {
	const input: QuizInput = {
		...quiz,
		shuffleQuestions: true,
		shuffleAnswers: true,
		questions: [{ ...quiz.questions[0], type: "multipleChoice" }, multi, free],
	};
	const room = newRoom("ABCDEF", input, 0, first);
	const snapshot = structuredClone(room.quiz);
	const a = addPlayer(room, "Alice"),
		b = addPlayer(room, "Bob");
	const advance = (action: Parameters<typeof hostAction>[1]) =>
		hostAction(room, action, room.version, 2000);
	advance("start");
	assert.equal(view(room).question?.id, multi.id);
	assert.equal(view(room).correctIndices, undefined);
	submitAnswer(room, a.id, multi.id, [1, 2], 3000);
	submitAnswer(room, b.id, multi.id, [0, 2], 3000);
	advance("close");
	advance("reveal");
	assert.deepEqual(view(room).correctIndices, [2, 1]);
	assert.deepEqual(view(room).distribution, [1, 1, 2]);
	assert.equal(view(room, a.id).me?.points, 1400);
	assert.equal(view(room, b.id).me?.points, 0);
	advance("next");
	submitAnswer(room, a.id, free.id, "Café", 3000);
	advance("close");
	advance("reveal");
	advance("next");
	submitAnswer(room, a.id, quiz.questions[0].id, 0, 3000);
	advance("close");
	advance("reveal");
	assert.equal(view(room).correctIndex, 0);
	assert.equal(view(room, a.id).me?.points, 1400);
	advance("next");
	const stats = analytics(room);
	assert.deepEqual(
		stats.questions.map((q) => q.id),
		[multi.id, free.id, quiz.questions[0].id],
	);
	assert.deepEqual(
		stats.questions.map((q) => q.correct),
		[1, 1, 1],
	);
	assert.deepEqual(stats.questions[0].distribution, [1, 1, 2]);
	assert.match(resultsCsv(room), /"question_2_text"/);
	assert.match(resultsCsv(room), /"Café"/);
	assert.deepEqual(room.quiz, snapshot);
});
