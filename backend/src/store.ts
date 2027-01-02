import { Pool } from "pg";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { Quiz, QuizInput } from "../../shared/types.js";
import { DomainError, type Room, newRoom, roomCode, summary } from "./domain.js";

export interface Store {
	listQuizzes(): Promise<Quiz[]>;
	getQuiz(id: string): Promise<Quiz>;
	saveQuiz(quiz: QuizInput, id?: string): Promise<Quiz>;
	deleteQuiz(id: string): Promise<void>;
	listRooms(): Promise<ReturnType<typeof summary>[]>;
	createRoom(quiz: QuizInput): Promise<Room>;
	getRoom(code: string): Promise<Room>;
	mutate<T>(code: string, fn: (room: Room) => T): Promise<{ room: Room; result: T }>;
	due(now: number): Promise<string[]>;
}
export class PostgresStore implements Store {
	constructor(private pool: Pool) {}
	async init() {
		await this.pool.query(await readFile(process.env.SCHEMA_PATH || "db/schema.sql", "utf8"));
	}
	async listQuizzes() {
		const { rows } = await this.pool.query(
			"SELECT id, data, updated_at FROM quizzes ORDER BY updated_at DESC LIMIT 200",
		);
		return rows.map(
			(r) => ({ ...r.data, id: r.id, updatedAt: r.updated_at.toISOString() }) as Quiz,
		);
	}
	async getQuiz(id: string): Promise<Quiz> {
		const { rows } = await this.pool.query(
			"SELECT id,data,updated_at FROM quizzes WHERE id=$1",
			[id],
		);
		if (!rows.length) throw new DomainError("Quiz not found.", 404);
		return { ...rows[0].data, id: rows[0].id, updatedAt: rows[0].updated_at.toISOString() };
	}
	async saveQuiz(quiz: QuizInput, id?: string): Promise<Quiz> {
		const qid = id ?? randomUUID();
		const result = id
			? await this.pool.query(
					"UPDATE quizzes SET data=$2,updated_at=now() WHERE id=$1 RETURNING updated_at",
					[qid, quiz],
				)
			: await this.pool.query(
					"INSERT INTO quizzes(id,data) VALUES($1,$2) RETURNING updated_at",
					[qid, quiz],
				);
		if (!result.rows.length) throw new DomainError("Quiz not found.", 404);
		return { ...quiz, id: qid, updatedAt: result.rows[0].updated_at.toISOString() };
	}
	async deleteQuiz(id: string) {
		if (!(await this.pool.query("DELETE FROM quizzes WHERE id=$1", [id])).rowCount)
			throw new DomainError("Quiz not found.", 404);
	}
	async listRooms() {
		const { rows } = await this.pool.query(
			"SELECT state FROM rooms ORDER BY created_at DESC LIMIT 100",
		);
		return rows.map((r) => summary(r.state));
	}
	async createRoom(quiz: QuizInput) {
		const room = newRoom(roomCode(), quiz);
		for (let attempt = 0; attempt < 10; attempt++) {
			if (attempt > 0) room.code = roomCode();
			const result = await this.pool.query(
				"INSERT INTO rooms(code,state) VALUES($1,$2) ON CONFLICT DO NOTHING",
				[room.code, room],
			);
			if (result.rowCount) return room;
		}
		throw new DomainError("Could not allocate a unique room code.", 503);
	}
	async getRoom(code: string): Promise<Room> {
		const { rows } = await this.pool.query("SELECT state FROM rooms WHERE code=$1", [code]);
		if (!rows.length) throw new DomainError("Room not found.", 404);
		return rows[0].state;
	}
	async mutate<T>(code: string, fn: (room: Room) => T) {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			const { rows } = await client.query(
				"SELECT state FROM rooms WHERE code=$1 FOR UPDATE",
				[code],
			);
			if (!rows.length) throw new DomainError("Room not found.", 404);
			const room: Room = rows[0].state;
			const version = room.version;
			const result = fn(room);
			if (version !== room.version)
				await client.query("UPDATE rooms SET state=$2, deadline_ms=$3 WHERE code=$1", [
					code,
					room,
					room.phase === "question" ? room.deadline : null,
				]);
			await client.query("COMMIT");
			return { room, result };
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	}
	async due(now: number) {
		const { rows } = await this.pool.query(
			"SELECT code FROM rooms WHERE deadline_ms <= $1 ORDER BY deadline_ms LIMIT 100",
			[now],
		);
		return rows.map((r) => r.code as string);
	}
}
