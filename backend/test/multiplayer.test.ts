import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { io as client, type Socket } from "socket.io-client";
import { createApp } from "../src/app.js";
import { MemoryStore } from "./memory-store.js";
import { quiz, multi, free, syntheticImage } from "./fixture.js";
import type { Ack, RoomView, Quiz, GuestIdentity } from "../../shared/types.js";

test(
	"real HTTP + Socket.IO multiplayer flow, reconnect, concurrent answers and CSV",
	{ timeout: 15000 },
	async (t) => {
		const memory = new MemoryStore();
		const app = createApp(
			memory,
			{ check: async () => {} },
			{
				hostKey: "test-host-key",
				cookieSecret: "test-only-cookie-signing-secret",
				origins: [],
				secureCookie: false,
				checkHealth: async () => {},
			},
		);
		app.server.listen(0, "127.0.0.1");
		await once(app.server, "listening");
		const address = app.server.address();
		assert.ok(address && typeof address !== "string");
		const url = "http://127.0.0.1:" + address.port;
		const sockets: Socket[] = [];
		t.after(async () => {
			sockets.forEach((s) => s.disconnect());
			await app.stop();
		});
		let cookie = "";
		const http = (path: string, method = "GET", body?: unknown, host = false) =>
			fetch(url + "/api" + path, {
				method,
				headers: {
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
					...(host ? { Cookie: cookie } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			});
		assert.equal((await http("/quizzes")).status, 401);
		const login = await http("/host/login", "POST", { key: "test-host-key" });
		assert.equal(login.status, 200);
		cookie = login.headers.get("set-cookie")!.split(";")[0];
		const image = await syntheticImage("png");
		const future = await syntheticImage("jpeg");
		const upload = (image: string) =>
			http("/quizzes", "POST", { ...quiz, questions: [{ ...free, image }] }, true);
		// Pad the synthetic JPEG with valid comment segments to the exact upload limit.
		const jpeg = Buffer.from(future.split(",")[1], "base64");
		const parts = [jpeg.subarray(0, 2)];
		for (let remaining = 512000 - jpeg.length; remaining > 0; ) {
			const segment = Buffer.alloc(Math.min(64000, remaining), 32);
			segment.writeUInt16BE(0xfffe);
			segment.writeUInt16BE(segment.length - 2, 2);
			parts.push(segment);
			remaining -= segment.length;
		}
		const boundary = await upload(
			"data:image/jpeg;base64," +
				Buffer.concat([...parts, jpeg.subarray(2)]).toString("base64"),
		);
		assert.equal(boundary.status, 201);
		await boundary.arrayBuffer();
		for (const invalid of [
			"data:image/jpeg;base64," +
				Buffer.from([255, 216, 255, 0, 255, 217]).toString("base64"),
			"https://example.invalid/file.png",
			"data:image/svg+xml;base64,PHN2Zy8+",
			"data:image/webp;base64,AAAA",
			image.replace("png", "jpeg"),
			image.slice(0, -12),
			future.slice(0, -10),
			image + "=",
			"data:image/png;base64," + Buffer.from("<svg/>").toString("base64"),
		]) {
			const response = await upload(invalid);
			assert.equal(response.status, 400);
			assert.match(await response.text(), /PNG or JPEG/);
		}
		const oversized = await upload(
			"data:image/jpeg;base64," + Buffer.alloc(512001).toString("base64"),
		);
		assert.equal(oversized.status, 400);
		assert.match(await oversized.text(), /500 KiB/);
		assert.equal((await upload("a".repeat(4 * 1024 * 1024))).status, 413);
		const aiQuestion = {
			...free,
			gradingMode: "ai",
			referenceAnswer: "Coffee shop",
			acceptedAnswers: undefined,
		};
		const draft = await http(
			"/quizzes",
			"POST",
			{ ...quiz, questions: [multi, aiQuestion] },
			true,
		);
		assert.equal(draft.status, 201);
		const draftQuiz: Quiz = await draft.json();
		const configured = {
			...aiQuestion,
			image,
			referenceAnswer: "カフェ",
			gradingCriteria: "Accept equivalent descriptions",
			acceptedAnswers: ["Cafe"],
		};
		const update = await http(
			"/quizzes/" + draftQuiz.id,
			"PUT",
			{
				...quiz,
				shuffleQuestions: true,
				shuffleAnswers: true,
				questions: [multi, configured],
			},
			true,
		);
		assert.equal(update.status, 200);
		const saved: Quiz = await (
			await http("/quizzes/" + draftQuiz.id, "GET", undefined, true)
		).json();
		assert.deepEqual(saved.questions[1], configured);
		const duplicate = await http(
			"/quizzes",
			"POST",
			{
				title: { en: "Copy" },
				branding: saved.branding,
				questions: saved.questions,
				shuffleQuestions: saved.shuffleQuestions,
				shuffleAnswers: saved.shuffleAnswers,
			},
			true,
		);
		assert.equal(duplicate.status, 201);
		const copy: Quiz = await duplicate.json();
		assert.notEqual(copy.id, saved.id);
		assert.equal(copy.shuffleQuestions, true);
		assert.equal(copy.shuffleAnswers, true);
		assert.deepEqual(copy.questions, saved.questions);
		for (const quizId of [saved.id, copy.id]) {
			const blocked = await http("/rooms", "POST", { quizId }, true);
			assert.equal(blocked.status, 409);
			assert.match(await blocked.text(), /AI-assisted grading/);
		}
		assert.equal(memory.rooms.size, 0);
		const created = await http(
			"/quizzes",
			"POST",
			{ ...quiz, questions: [...quiz.questions, multi, free] },
			true,
		);
		assert.equal(created.status, 201);
		const q: Quiz = await created.json();
		assert.equal(q.questions[0].type, "multipleChoice");
		const second = {
			...quiz.questions[1],
			image: future,
			type: "trueFalse",
			text: { en: "3 + 3 = 7" },
			options: [{ en: "True" }, { en: "False" }],
			correctIndex: 1,
			seconds: 30,
		};
		const edited = await http(
			"/quizzes/" + q.id,
			"PUT",
			{
				...quiz,
				questions: [
					{ ...quiz.questions[0], image },
					second,
					{ ...multi, seconds: 30, speedBonus: 0 },
					{
						...free,
						seconds: 30,
						speedBonus: 0,
						acceptedAnswers: ["Café", "カフェ", "Cafe"],
					},
				],
			},
			true,
		);
		assert.equal(edited.status, 200);
		const { code } = (await (await http("/rooms", "POST", { quizId: q.id }, true)).json()) as {
			code: string;
		};
		const a: GuestIdentity = await (
			await http("/rooms/" + code + "/join", "POST", { name: "Alice" })
		).json();
		const b: GuestIdentity = await (
			await http("/rooms/" + code + "/join", "POST", { name: "Bob" })
		).json();
		const connect = (auth: object, host = false) => {
			const s = client(url, {
				auth,
				extraHeaders: host ? { Cookie: cookie } : undefined,
				transports: ["websocket"],
				forceNew: true,
				reconnection: false,
			});
			sockets.push(s);
			return s;
		};
		const state = (s: Socket, predicate: (v: RoomView) => boolean) => {
			return new Promise<RoomView>((resolve, reject) => {
				const timeout = setTimeout(() => {
					s.off("room:state", handler);
					reject(Error("Timed out waiting for room state"));
				}, 4000);
				const handler = (v: RoomView) => {
					if (predicate(v)) {
						clearTimeout(timeout);
						s.off("room:state", handler);
						resolve(v);
					}
				};
				s.on("room:state", handler);
			});
		};
		const emit = (s: Socket, event: string, payload: unknown): Promise<Ack<null>> =>
			s.timeout(3000).emitWithAck(event, payload);
		const h = connect({ code, role: "host" }, true),
			p1 = connect({ code, role: "guest", token: a.token }),
			p2 = connect({ code, role: "guest", token: b.token });
		const screen = connect({ code, role: "presenter" }, true);
		const [lobby, screenLobby] = await Promise.all([
			state(h, (v) => v.phase === "lobby"),
			state(screen, (v) => v.phase === "lobby"),
			state(p1, (v) => v.phase === "lobby"),
			state(p2, (v) => v.phase === "lobby"),
		]);
		assert.equal(lobby.players.length, 2);
		assert.ok(!JSON.stringify(screenLobby).includes(image));
		assert.equal(screenLobby.players.length, 2);
		assert.equal(
			(await emit(screen, "host:action", { action: "start", version: lobby.version })).ok,
			false,
		);
		assert.equal(
			(await emit(p1, "host:action", { action: "start", version: lobby.version })).ok,
			false,
		);
		const active1 = state(p1, (v) => v.phase === "question");
		const hostActive = state(h, (v) => v.phase === "question");
		assert.equal(
			(await emit(h, "host:action", { action: "start", version: lobby.version })).ok,
			true,
		);
		const [first] = await Promise.all([active1, hostActive]);
		for (const live of [first, await hostActive]) {
			assert.equal(live.question?.image, image);
			assert.ok(!JSON.stringify(live).includes(future));
		}
		assert.equal(first.correctIndex, undefined);
		assert.equal(
			(await emit(screen, "answer", { questionId: first.question!.id, option: 1 })).ok,
			false,
		);
		const projected = state(screen, (v) => v.phase === "question" && v.answeredCount === 2);
		const answered = state(h, (v) => v.answeredCount === 2);
		const commands = await Promise.all([
			emit(p1, "answer", { questionId: first.question!.id, option: 1 }),
			emit(p2, "answer", { questionId: first.question!.id, option: 0 }),
		]);
		assert.ok(commands.every((r) => r.ok));
		let hostState = await answered;
		assert.equal(
			(await emit(p1, "answer", { questionId: first.question!.id, option: 1 })).ok,
			true,
		);
		assert.equal(
			(await emit(p1, "answer", { questionId: first.question!.id, option: 0 })).ok,
			false,
		);
		p1.disconnect();
		const reconnected = connect({ code, role: "guest", token: a.token });
		assert.equal((await state(reconnected, (v) => v.answeredCount === 2)).me?.selected, 1);
		const projectedClosed = state(screen, (v) => v.phase === "closed");
		const closed = state(h, (v) => v.phase === "closed");
		assert.ok(
			(await emit(h, "host:action", { action: "close", version: hostState.version })).ok,
		);
		hostState = await closed;
		for (const snapshot of [await projected, await projectedClosed]) {
			assert.equal(snapshot.me, undefined);
			assert.equal(snapshot.correctIndex, undefined);
			assert.ok(snapshot.question);
			assert.equal(snapshot.question.image, image);
			assert.ok(!JSON.stringify(snapshot).includes(future));
			assert.ok(!("correctIndex" in snapshot.question));
			assert.equal(snapshot.distribution, undefined);
			assert.deepEqual(
				snapshot.players.map((p) => p.score),
				[0, 0],
			);
		}
		assert.equal(
			(
				await emit(h, "host:action", {
					action: "toggleLeaderboard",
					version: hostState.version,
				})
			).ok,
			false,
		);
		const projectedReveal = state(screen, (v) => v.phase === "reveal");
		const reveal = state(reconnected, (v) => v.phase === "reveal"),
			hostReveal = state(h, (v) => v.phase === "reveal");
		assert.ok(
			(await emit(h, "host:action", { action: "reveal", version: hostState.version })).ok,
		);
		assert.equal((await reveal).correctIndex, 1);
		hostState = await hostReveal;
		const result = await projectedReveal;
		for (const live of [result, hostState, await reveal]) {
			assert.equal(live.question?.image, image);
			assert.ok(!JSON.stringify(live).includes(future));
		}
		assert.equal(result.correctIndex, 1);
		assert.deepEqual(result.distribution, [1, 1]);
		assert.ok(result.players[0].score >= 1000);
		const board = state(screen, (v) => v.showLeaderboard);
		assert.ok(
			(
				await emit(h, "host:action", {
					action: "toggleLeaderboard",
					version: hostState.version,
				})
			).ok,
		);
		assert.equal((await board).phase, "reveal");
		screen.disconnect();
		const restored = connect({ code, role: "presenter" });
		hostState = await state(restored, (v) => v.showLeaderboard);
		assert.deepEqual(hostState.players, result.players);
		const reset = state(restored, (v) => v.index === 1);
		const next = state(h, (v) => v.index === 1 && v.phase === "question");
		assert.ok(
			(await emit(h, "host:action", { action: "next", version: hostState.version })).ok,
		);
		hostState = await next;
		assert.equal((await reset).showLeaderboard, false);
		assert.equal(hostState.question?.type, "trueFalse");
		assert.equal(hostState.question?.seconds, 30);
		assert.deepEqual(
			hostState.question?.options.map((o) => o.en),
			["True", "False"],
		);
		assert.equal(hostState.correctIndex, undefined);
		const questionId = second.id;
		assert.equal((await emit(p2, "answer", { questionId, option: 2 })).ok, false);
		const both = state(h, (v) => v.index === 1 && v.answeredCount === 2);
		assert.ok((await emit(p2, "answer", { questionId, option: 0 })).ok);
		assert.ok((await emit(reconnected, "answer", { questionId, option: 1 })).ok);
		hostState = await both;
		const close2 = state(h, (v) => v.index === 1 && v.phase === "closed");
		assert.ok(
			(await emit(h, "host:action", { action: "close", version: hostState.version })).ok,
		);
		hostState = await close2;
		const publicReveal = state(restored, (v) => v.index === 1 && v.phase === "reveal");
		const reveal2 = state(h, (v) => v.index === 1 && v.phase === "reveal");
		assert.ok(
			(await emit(h, "host:action", { action: "reveal", version: hostState.version })).ok,
		);
		hostState = await reveal2;
		for (const snapshot of [hostState, await publicReveal]) {
			assert.equal(snapshot.correctIndex, 1);
			assert.deepEqual(snapshot.distribution, [1, 1]);
			assert.deepEqual(
				snapshot.players.map((p) => p.score),
				[result.players[0].score + 1000, 0],
			);
		}
		async function advance(action: "next" | "close" | "reveal", phase: RoomView["phase"]) {
			const target = hostState.index + (action === "next" ? 1 : 0);
			const update = state(h, (v) => v.index === target && v.phase === phase);
			assert.ok((await emit(h, "host:action", { action, version: hostState.version })).ok);
			hostState = await update;
		}
		await advance("next", "question");
		assert.equal(hostState.question?.type, "multipleSelection");
		const vote = (socket: Socket, option: number | number[]) =>
			emit(socket, "answer", { questionId: multi.id, option });
		for (const invalid of [1, [], [1, 1], [0, 3]])
			assert.equal((await vote(p2, invalid)).ok, false);
		const answers3 = state(h, (v) => v.index === 2 && v.answeredCount === 2);
		const votes = await Promise.all([vote(reconnected, [2, 0]), vote(p2, [1, 2])]);
		assert.ok(votes.every((v) => v.ok));
		hostState = await answers3;
		assert.doesNotMatch(JSON.stringify(hostState), /correctIndices|distribution/);
		assert.equal((await vote(p2, [0, 2])).ok, false);
		reconnected.disconnect();
		const again = connect({ code, role: "guest", token: a.token });
		assert.deepEqual((await state(again, (v) => v.index === 2)).me?.selected, [2, 0]);
		await advance("close", "closed");
		const screen3 = state(restored, (v) => v.index === 2 && v.phase === "reveal");
		await advance("reveal", "reveal");
		for (const snapshot of [hostState, await screen3]) {
			assert.deepEqual(snapshot.correctIndices, [0, 2]);
			assert.deepEqual(snapshot.distribution, [1, 1, 2]);
			assert.deepEqual(
				snapshot.players.map((p) => p.score),
				[result.players[0].score + 2000, 0],
			);
		}
		await advance("next", "question");
		assert.equal(hostState.question?.type, "freeText");
		assert.deepEqual(hostState.question?.options, []);
		const write = (socket: Socket, option: unknown) =>
			emit(socket, "answer", { questionId: free.id, option });
		for (const invalid of [1, [1], "", "　", "a".repeat(201)])
			assert.equal((await write(p2, invalid)).ok, false);
		const public4 = state(restored, (v) => v.index === 3 && v.answeredCount === 2);
		const host4 = state(h, (v) => v.index === 3 && v.answeredCount === 2);
		const raw = "  cAfE  ";
		assert.ok(
			(await Promise.all([write(again, raw), write(p2, "private response")])).every(
				(r) => r.ok,
			),
		);
		hostState = await host4;
		for (const snapshot of [hostState, await public4])
			assert.doesNotMatch(
				JSON.stringify(snapshot),
				/acceptedAnswers|Café|cAfE|private response/,
			);
		again.disconnect();
		const last = connect({ code, role: "guest", token: a.token });
		const own = await state(last, (v) => v.index === 3);
		assert.equal(own.me?.selected, raw);
		assert.equal(own.me?.points, undefined);
		assert.doesNotMatch(JSON.stringify(own), /acceptedAnswers|private response/);
		assert.equal((await write(last, "changed")).ok, false);
		await advance("close", "closed");
		assert.equal(hostState.textReveal, undefined);
		const revealed = state(restored, (v) => v.index === 3 && v.phase === "reveal");
		const personal = state(last, (v) => v.phase === "reveal");
		await advance("reveal", "reveal");
		for (const snapshot of [hostState, await revealed]) {
			assert.deepEqual(snapshot.textReveal, {
				acceptedAnswers: ["Café", "カフェ", "Cafe"],
				correct: 1,
				incorrect: 1,
			});
			assert.doesNotMatch(JSON.stringify(snapshot), /cAfE|private response/);
		}
		assert.equal((await personal).me?.points, 1000);
		const projectedFinal = state(restored, (v) => v.phase === "finished");
		const final = state(h, (v) => v.phase === "finished");
		assert.ok(
			(await emit(h, "host:action", { action: "next", version: hostState.version })).ok,
		);
		assert.deepEqual((await projectedFinal).players, (await final).players);
		assert.equal((await http("/rooms/" + code + "/analytics")).status, 401);
		const stats = await (
			await http("/rooms/" + code + "/analytics", "GET", undefined, true)
		).json();
		assert.equal(stats.answers, 8);
		assert.equal(stats.accuracy, 0.5);
		assert.ok(stats.questions[3].responses.some((r: { text: string }) => r.text === raw));
		assert.equal((await http("/rooms/" + code + "/export.csv")).status, 401);
		assert.equal(stats.leaderboard[0].name, "Alice");
		assert.match(
			await (await http("/rooms/" + code + "/export.csv", "GET", undefined, true)).text(),
			/private response/,
		);
		await t.test(
			"shuffled room shares the stored order across sockets and reconnects",
			async () => {
				const savedQuiz: Quiz = await (
					await http(
						"/quizzes",
						"POST",
						{
							...quiz,
							shuffleQuestions: true,
							shuffleAnswers: true,
							questions: [...quiz.questions, multi].map((q) => ({
								...q,
								seconds: 30,
							})),
						},
						true,
					)
				).json();
				const { code } = await (
					await http("/rooms", "POST", { quizId: savedQuiz.id }, true)
				).json();
				const snapshot = (await memory.getRoom(code)).quiz;
				const { token } = await (
					await http("/rooms/" + code + "/join", "POST", { name: "Carol" })
				).json();
				const auth = { code, role: "guest", token };
				const host = connect({ code, role: "host" }, true),
					guest = connect(auth),
					presenter = connect({ code, role: "presenter" });
				const peers = [host, guest, presenter];
				const [lobby] = await Promise.all(
					peers.map((s) => state(s, (v) => v.phase === "lobby")),
				);
				let version = lobby.version;
				for (const [i, q] of snapshot.questions.entries()) {
					const active = peers.map((s) =>
						state(s, (v) => v.phase === "question" && v.index === i),
					);
					assert.ok(
						(
							await emit(host, "host:action", {
								action: i === 0 ? "start" : "next",
								version,
							})
						).ok,
					);
					const views = await Promise.all(active);
					for (const v of views) {
						assert.equal(v.question?.id, q.id);
						assert.deepEqual(v.question?.options, q.options);
						assert.equal(v.correctIndex, undefined);
						assert.equal(v.correctIndices, undefined);
					}
					if (i === 0) {
						guest.disconnect();
						peers[1] = connect(auth);
						const recovered = await state(peers[1], (v) => v.phase === "question");
						assert.deepEqual(recovered.question, views[0].question);
					}
					version = views[0].version;
					for (const [action, phase] of [
						["close", "closed"],
						["reveal", "reveal"],
					] as const) {
						const changed = state(host, (v) => v.phase === phase && v.index === i);
						assert.ok((await emit(host, "host:action", { action, version })).ok);
						version = (await changed).version;
					}
				}
				assert.deepEqual((await memory.getRoom(code)).quiz, snapshot);
			},
		);
	},
);
