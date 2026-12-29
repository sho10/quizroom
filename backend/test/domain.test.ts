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
import { quiz } from "./fixture.js";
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
