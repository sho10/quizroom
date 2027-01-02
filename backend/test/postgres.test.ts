import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { PostgresStore } from "../src/store.js";
import { addPlayer, hostAction, submitAnswer, expire } from "../src/domain.js";
import { quiz, multi, free, syntheticImage } from "./fixture.js";

test(
	"PostgreSQL serializes concurrent writes and preserves sessions across store instances",
	{
		skip: !process.env.TEST_DATABASE_URL,
		timeout: 15000,
	},
	async () => {
		const schema = "test_" + randomUUID().replaceAll("-", "");
		const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
		const pool = new Pool({
			connectionString: process.env.TEST_DATABASE_URL,
			options: "-c search_path=" + schema,
		});
		try {
			await admin.query("CREATE SCHEMA " + schema);
			process.env.SCHEMA_PATH ??= "../db/schema.sql";
			const store = new PostgresStore(pool);
			await store.init();
			const image = await syntheticImage("jpeg");
			const original = await store.saveQuiz({ ...quiz, questions: [{ ...multi, image }] });
			const fresh = new PostgresStore(pool);
			const questions = (await fresh.getQuiz(original.id)).questions;
			assert.equal(questions[0].image, image);
			const copy = await store.saveQuiz({ ...quiz, questions });
			const snapshot = await store.createRoom(original);
			await store.saveQuiz({ ...quiz, questions: [multi] }, original.id);
			assert.equal((await fresh.getQuiz(original.id)).questions[0].image, undefined);
			assert.equal((await fresh.getQuiz(copy.id)).questions[0].image, image);
			assert.equal((await fresh.getRoom(snapshot.code)).quiz.questions[0].image, image);
			const shuffled = await store.saveQuiz({
				...quiz,
				shuffleQuestions: true,
				shuffleAnswers: true,
				questions: [...quiz.questions, multi, free],
			});
			const live = await store.createRoom(shuffled);
			assert.deepEqual(await fresh.getQuiz(shuffled.id), shuffled);
			await store.mutate(live.code, (r) => addPlayer(r, "Shuffle"));
			await store.mutate(live.code, (r) => hostAction(r, "start", r.version, 1000));
			await store.saveQuiz(quiz, shuffled.id);
			const resumed = await new PostgresStore(pool).getRoom(live.code);
			assert.deepEqual(resumed.quiz, live.quiz);
			assert.equal(resumed.quiz.shuffleAnswers, true);
			assert.equal(resumed.quiz.shuffleQuestions, true);
			await store.mutate(live.code, (r) => expire(r, 6000));
			const draft = await store.saveQuiz({
				...quiz,
				questions: [{ ...free, gradingMode: "ai", referenceAnswer: "Cafe" }],
			});
			const configured = {
				...free,
				gradingMode: "ai" as const,
				referenceAnswer: "カフェ",
				gradingCriteria: "A place serving coffee",
			};
			await store.saveQuiz({ ...quiz, questions: [configured] }, draft.id);
			const reloaded = await new PostgresStore(pool).getQuiz(draft.id);
			assert.deepEqual(reloaded.questions, [configured]);
			const duplicate = await store.saveQuiz({ ...quiz, questions: reloaded.questions });
			assert.deepEqual((await new PostgresStore(pool).getQuiz(duplicate.id)).questions, [
				configured,
			]);
			await assert.rejects(store.createRoom(reloaded), /AI-assisted grading/);
			const created = await store.saveQuiz({ ...quiz, questions: [multi, free] });
			const edited = { ...multi, correctIndices: [1, 2] };
			const written = { ...free, acceptedAnswers: ["カフェ", "Cafe"] };
			await store.saveQuiz({ ...quiz, questions: [edited, written] }, created.id);
			const saved = await new PostgresStore(pool).getQuiz(created.id);
			assert.deepEqual(saved.questions, [edited, written]);
			assert.equal(saved.questions[1].gradingMode, undefined);
			const session = await store.createRoom(saved);
			const guest = await store.mutate(session.code, (r) => addPlayer(r, "Carol"));
			await store.mutate(session.code, (r) => hostAction(r, "start", r.version, 1000));
			await store.mutate(session.code, (r) =>
				submitAnswer(r, guest.result.id, multi.id, [2, 1], 2000),
			);
			const persisted = await new PostgresStore(pool).getRoom(session.code);
			assert.deepEqual(persisted.answers[0].option, [2, 1]);
			assert.equal(persisted.answers[0].points, 1400);
			await store.mutate(session.code, (r) => expire(r, 6000));
			for (const action of ["reveal", "next"] as const)
				await store.mutate(session.code, (r) => hostAction(r, action, r.version, 7000));
			await store.mutate(session.code, (r) =>
				submitAnswer(r, guest.result.id, free.id, " カフェ ", 8000),
			);
			const restored = await new PostgresStore(pool).getRoom(session.code);
			assert.equal(restored.answers[1].option, " カフェ ");
			assert.equal(restored.answers[1].points, 1400);
			await store.mutate(session.code, (r) => expire(r, 12000));
			const room = await store.createRoom(quiz);
			const [a, b] = await Promise.all([
				store.mutate(room.code, (r) => addPlayer(r, "Alice")),
				store.mutate(room.code, (r) => addPlayer(r, "Bob")),
			]);
			const version = (await store.getRoom(room.code)).version;
			await store.mutate(room.code, (r) => hostAction(r, "start", version, 1000));
			const qid = quiz.questions[0].id;
			await Promise.all([
				store.mutate(room.code, (r) => submitAnswer(r, a.result.id, qid, 1, 2000)),
				store.mutate(room.code, (r) => submitAnswer(r, b.result.id, qid, 0, 2000)),
				store.mutate(room.code, (r) => submitAnswer(r, a.result.id, qid, 1, 2000)),
			]);
			const restarted = new PostgresStore(pool);
			assert.equal((await restarted.getRoom(room.code)).answers.length, 2);
			assert.deepEqual(await restarted.due(6000), [room.code]);
			await restarted.mutate(room.code, (r) => expire(r, 6000));
			assert.equal((await restarted.getRoom(room.code)).phase, "closed");
			for (const action of ["reveal", "toggleLeaderboard"] as const) {
				await restarted.mutate(room.code, (r) => hostAction(r, action, r.version, 7000));
			}
			const recovered = await new PostgresStore(pool).getRoom(room.code);
			assert.equal(recovered.phase, "reveal");
			assert.equal(recovered.showLeaderboard, true);
		} finally {
			await pool.end();
			await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
			await admin.end();
		}
	},
);
