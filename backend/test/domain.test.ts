import { test } from "node:test";
import assert from "node:assert/strict";
import {
	addPlayer,
	analytics,
	expire,
	findPlayer,
	hostAction,
	newRoom,
	resultsCsv,
	submitAnswer,
	view,
	csvCell,
} from "../src/domain.js";
import { quizSchema } from "../src/validation.js";
import { issueHostCookie, verifyHost, COOKIE } from "../src/auth.js";
import { quiz, multi, free } from "./fixture.js";
const start = () => {
	const room = newRoom("ABCD23", quiz, 1000);
	const alice = addPlayer(room, "Alice"),
		bob = addPlayer(room, "Bob");
	hostAction(room, "start", room.version, 1000);
	return { room, alice, bob };
};
test("quiz validation and snapshot isolation", () => {
	assert.ok(quizSchema.safeParse(quiz).success);
	assert.equal(
		quizSchema.safeParse({ ...quiz, questions: [{ ...quiz.questions[0], correctIndex: 4 }] })
			.success,
		false,
	);
	const room = newRoom("ABCD23", quiz);
	room.quiz.title.en = "Snapshot";
	assert.equal(quiz.title.en, "Test quiz");
});
test("player reconnect tokens are hashed and name collisions rejected", () => {
	const room = newRoom("ABCD23", quiz);
	const a = addPlayer(room, "Alice");
	assert.equal(findPlayer(room, a.token).id, a.id);
	assert.notEqual(room.players[0].tokenHash, a.token);
	assert.throws(() => findPlayer(room, "0".repeat(64)), /Invalid/);
	assert.throws(() => addPlayer(room, "alice"), /already/);
	assert.doesNotMatch(JSON.stringify(view(room)), /tokenHash|correctIndex/);
});
test("first answer only, idempotent repeat, server scoring and no early answer leaks", () => {
	const { room, alice, bob } = start();
	const id = quiz.questions[0].id;
	assert.equal(submitAnswer(room, alice.id, id, 1, 2000), true);
	assert.equal(submitAnswer(room, alice.id, id, 1, 2500), false);
	assert.throws(() => submitAnswer(room, alice.id, id, 0, 2500), /already/);
	submitAnswer(room, bob.id, id, 0, 2500);
	const state = view(room, alice.id, 2500);
	assert.equal(state.me?.selected, 1);
	assert.equal(state.me?.score, 0);
	assert.equal(state.me?.points, undefined);
	assert.equal(state.correctIndex, undefined);
	assert.equal(state.distribution, undefined);
	assert.ok(state.players.every((p) => p.score === 0));
	assert.equal(room.answers[0].points, 1400);
	hostAction(room, "close", room.version, 3000);
	hostAction(room, "reveal", room.version, 3000);
	assert.equal(view(room, alice.id).correctIndex, 1);
	assert.deepEqual(view(room).distribution, [1, 1]);
	assert.equal(view(room, alice.id).me?.score, 1400);
});
test("deadline is authoritative; expiry and stale host actions", () => {
	const { room, alice } = start();
	assert.throws(() => submitAnswer(room, alice.id, quiz.questions[0].id, 1, 6000), /no longer/);
	assert.equal(expire(room, 5999), false);
	assert.equal(expire(room, 6000), true);
	assert.equal(room.phase, "closed");
	assert.throws(() => hostAction(room, "reveal", room.version - 1, 6000), /changed/);
	hostAction(room, "reveal", room.version, 6000);
	hostAction(room, "next", room.version, 6100);
	assert.equal(room.index, 1);
	assert.throws(() => submitAnswer(room, alice.id, quiz.questions[0].id, 1, 6200), /no longer/);
});
test("complete quiz, analytics and CSV formula protection", () => {
	const room = newRoom("ABCD23", quiz),
		a = addPlayer(room, "=2+2");
	hostAction(room, "start", room.version, 1000);
	submitAnswer(room, a.id, quiz.questions[0].id, 1, 2000);
	hostAction(room, "close", room.version, 2001);
	hostAction(room, "reveal", room.version, 2002);
	assert.throws(() => analytics(room), /finishes/);
	hostAction(room, "next", room.version, 3000);
	submitAnswer(room, a.id, quiz.questions[1].id, 0, 3001);
	hostAction(room, "close", room.version, 4000);
	hostAction(room, "reveal", room.version, 4000);
	hostAction(room, "next", room.version, 4000);
	const stats = analytics(room);
	assert.equal(stats.accuracy, 1);
	assert.equal(stats.leaderboard[0].score, 2400);
	assert.match(resultsCsv(room), /"'=2\+2"/);
	assert.equal(csvCell('name, "quoted"'), '"name, ""quoted"""');
});
test("host cookie signature and expiry", () => {
	const key = "test-cookie-secret-not-real";
	const token = issueHostCookie(key, 1000);
	assert.ok(verifyHost(COOKIE + "=" + token, key, 2000));
	assert.equal(verifyHost(COOKIE + "=" + token + "0", key, 2000), false);
	assert.equal(verifyHost(COOKIE + "=" + token, key, 86402000), false);
});

test("True/False accepts either correct answer and rejects altered options", () => {
	const options = [{ en: "True" }, { en: "False" }];
	const parse = (patch: object) =>
		quizSchema.safeParse({
			...quiz,
			questions: [{ ...quiz.questions[0], type: "trueFalse", options, ...patch }],
		});
	for (const correctIndex of [0, 1]) assert.ok(parse({ correctIndex }).success);
	for (const patch of [
		{ type: "unknown" },
		{ correctIndex: 2 },
		{ options: options.slice(1) },
		{ options: [...options, { en: "Maybe" }] },
		{ options: [...options].reverse() },
		{ options: [{ en: "True", ja: "誤り" }, options[1]] },
	])
		assert.equal(parse(patch).success, false);
});

test("Multiple Selection requires at least two distinct in-range correct indexes", () => {
	const parse = (patch: object) =>
		quizSchema.safeParse({ ...quiz, questions: [{ ...multi, ...patch }] }).success;
	assert.ok(parse({}));
	for (const correctIndices of [undefined, [], [0], [0, 0], [0, 3], [0, -1], [0, 1.5]])
		assert.equal(parse({ correctIndices }), false);
	assert.equal(parse({ correctIndex: 0 }), false);
	assert.equal(parse({ type: "multipleChoice", correctIndex: 1 }), false);
});
test("Multiple Selection scores exact sets once with a speed bonus", () => {
	const room = newRoom("ABCD23", { ...quiz, questions: [multi] }, 1000);
	const players = ["Alice", "Bob", "Cara", "Dave"].map((name) => addPlayer(room, name));
	hostAction(room, "start", room.version, 1000);
	const answer = (i: number, option: number | number[], now = 2000) =>
		submitAnswer(room, players[i].id, multi.id, option, now);
	for (const invalid of [0, [], [0, 0], [0, 3], [-1], [1.2]])
		assert.throws(() => answer(0, invalid));
	assert.throws(() => answer(0, [0, 2], 6000));
	assert.ok(answer(0, [2, 0]));
	assert.equal(answer(0, [0, 2]), false);
	assert.throws(() => answer(0, [0]));
	answer(1, [0]);
	answer(2, [0, 1]);
	answer(3, [0, 1, 2]);
	assert.deepEqual(
		room.answers.map((a) => a.points),
		[1400, 0, 0, 0],
	);
	assert.deepEqual(view(room, players[0].id).me?.selected, [2, 0]);
	hostAction(room, "close", room.version, 3000);
	assert.doesNotMatch(JSON.stringify(view(room)), /correctIndices|distribution/);
	hostAction(room, "reveal", room.version, 3100);
	assert.deepEqual(view(room).distribution, [4, 2, 2]);
	hostAction(room, "next", room.version, 3200);
	assert.equal(analytics(room).accuracy, 0.25);
	assert.deepEqual(analytics(room).questions[0].distribution, [4, 2, 2]);
	assert.match(resultsCsv(room), /"Alice","1400","1","1"/);
});

test("Free Text requires valid aliases and excludes option keys", () => {
	const parse = (patch: object) =>
		quizSchema.safeParse({ ...quiz, questions: [{ ...free, ...patch }] }).success;
	assert.ok(parse({ acceptedAnswers: ["カフェ"] }));
	assert.ok(parse({ acceptedAnswers: ["a".repeat(200)] }));
	for (const acceptedAnswers of [
		undefined,
		[],
		["　"],
		["ok", ""],
		["x".repeat(201)],
		Array(11).fill("a"),
		[1],
	])
		assert.equal(parse({ acceptedAnswers }), false);
	for (const patch of [
		{ correctIndex: 0 },
		{ correctIndices: [0, 1] },
		{ options: multi.options },
		{ type: "multipleChoice", options: multi.options, correctIndex: 1 },
	])
		assert.equal(parse(patch), false);
});
test("Free Text uses exact NFC matches, preserves raw input and enforces submission rules", () => {
	const room = newRoom(
		"ABCD23",
		{ ...quiz, questions: [{ ...free, acceptedAnswers: [" Café ", "カフェ", "New York"] }] },
		1000,
	);
	const inputs = [
		"Café",
		"  CAFE\u0301　",
		"カフェ",
		"Cafe",
		"Café!",
		"New  York",
		"  =1+2",
		"York",
	];
	const players = inputs.map((_, i) => addPlayer(room, "Guest" + i));
	hostAction(room, "start", room.version, 1000);
	const answer = (value: string | number | number[], at = 2000) =>
		submitAnswer(room, players[0].id, free.id, value, at);
	for (const value of [1, [0], "", "  ", "\u0000", "x".repeat(201)])
		assert.throws(() => answer(value));
	assert.throws(() => answer("Café", 6000));
	assert.throws(() => submitAnswer(room, "unknown", free.id, "Café", 2000));
	inputs.forEach((input, i) => submitAnswer(room, players[i].id, free.id, input, 2000));
	assert.equal(answer("Café"), false);
	assert.throws(() => answer("カフェ"));
	assert.deepEqual(
		room.answers.map((a) => a.points),
		[1400, 1400, 1400, 0, 0, 0, 0, 0],
	);
	assert.equal(view(room, players[1].id).me?.selected, inputs[1]);
	assert.doesNotMatch(JSON.stringify(view(room)), /acceptedAnswers|Café|カフェ|=1/);
	hostAction(room, "close", room.version, 3000);
	assert.equal(view(room).textReveal, undefined);
	hostAction(room, "reveal", room.version, 3100);
	assert.equal(view(room).textReveal?.incorrect, 5);
	hostAction(room, "next", room.version, 3200);
	const stats = analytics(room);
	assert.equal(stats.averageResponseMs, 1000);
	assert.equal(stats.accuracy, 3 / 8);
	assert.deepEqual(
		stats.questions[0].responses?.map((r) => r.text),
		inputs,
	);
	assert.ok(resultsCsv(room).includes('"\'  =1+2"'));
	assert.ok(resultsCsv(room).includes(inputs[1]));
	const single = start();
	assert.throws(() =>
		submitAnswer(single.room, single.alice.id, quiz.questions[0].id, "1", 2000),
	);
});

test("Free Text defaults to exact and validates grading configuration by type", () => {
	const parse = (patch: object) =>
		quizSchema.safeParse({ ...quiz, questions: [{ ...free, ...patch }] });
	const old = quizSchema.parse({ ...quiz, questions: [free] });
	assert.equal(old.questions[0].gradingMode, "exact");
	assert.ok(parse({ gradingMode: "exact" }).success);
	assert.equal(parse({ gradingMode: "exact", acceptedAnswers: [] }).success, false);
	assert.equal(parse({ gradingMode: "other" }).success, false);
	assert.equal(parse({ gradingMode: "exact", referenceAnswer: "hidden" }).success, false);
	assert.equal(parse({ gradingCriteria: "hidden" }).success, false);
	const ai = { gradingMode: "ai", referenceAnswer: "カフェ", acceptedAnswers: undefined };
	assert.ok(parse(ai).success);
	assert.ok(parse({ ...ai, acceptedAnswers: [] }).success);
	assert.ok(
		parse({
			...ai,
			referenceAnswer: "a".repeat(1000),
			gradingCriteria: "基".repeat(2000),
			acceptedAnswers: ["Cafe"],
		}).success,
	);
	for (const patch of [
		{ referenceAnswer: undefined },
		{ referenceAnswer: "　" },
		{ referenceAnswer: "a".repeat(1001) },
		{ gradingCriteria: "x".repeat(2001) },
		{ gradingCriteria: 42 },
		{ acceptedAnswers: [""] },
		{ acceptedAnswers: Array(11).fill("a") },
	]) {
		assert.equal(parse({ ...ai, ...patch }).success, false);
	}
	const tf = {
		...quiz.questions[0],
		type: "trueFalse",
		options: [{ en: "True" }, { en: "False" }],
	};
	for (const q of [quiz.questions[0], tf, multi]) {
		assert.ok(quizSchema.safeParse({ ...quiz, questions: [q] }).success);
		for (const patch of [
			ai,
			{ gradingMode: "exact" },
			{ gradingCriteria: "criteria" },
			{ referenceAnswer: "answer" },
			{ acceptedAnswers: [] },
		]) {
			assert.equal(
				quizSchema.safeParse({ ...quiz, questions: [{ ...q, ...patch }] }).success,
				false,
			);
		}
	}
});
test("AI configuration blocks launch and stays out of pre-reveal projections", () => {
	const ai = {
		...free,
		gradingMode: "ai" as const,
		referenceAnswer: "private reference",
		gradingCriteria: "private criteria",
		acceptedAnswers: ["private alias"],
	};
	assert.throws(
		() => newRoom("ABCD23", { ...quiz, questions: [multi, ai] }),
		/AI-assisted grading/,
	);
	const lobby = newRoom("ABCD23", quiz);
	addPlayer(lobby, "Alice");
	lobby.quiz.questions.push(ai);
	assert.throws(() => hostAction(lobby, "start", lobby.version, 1000), /AI-assisted grading/);
	assert.equal(lobby.phase, "lobby");
	// Exercise the projection independently of the launch guard.
	const { room, alice } = start();
	room.quiz.questions[0] = ai;
	for (const phase of ["question", "closed"] as const) {
		room.phase = phase;
		for (const id of [undefined, alice.id]) {
			assert.doesNotMatch(
				JSON.stringify(view(room, id)),
				/gradingMode|referenceAnswer|gradingCriteria|acceptedAnswers|private/,
			);
		}
	}
});
