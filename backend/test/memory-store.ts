import { randomUUID } from "node:crypto";
import type { Quiz, QuizInput } from "../../shared/types.js";
import type { Store } from "../src/store.js";
import { DomainError, newRoom, roomCode, summary, type Room } from "../src/domain.js";

// Test double only. The application always uses PostgreSQL.
export class MemoryStore implements Store {
	quizzes = new Map<string, Quiz>();
	rooms = new Map<string, Room>();
	async listQuizzes() {
		return structuredClone([...this.quizzes.values()]);
	}
	async getQuiz(id: string) {
		const q = this.quizzes.get(id);
		if (!q) throw new DomainError("Quiz not found.", 404);
		return structuredClone(q);
	}
	async saveQuiz(input: QuizInput, id?: string) {
		if (id && !this.quizzes.has(id)) throw new DomainError("Quiz not found.", 404);
		const q = {
			...structuredClone(input),
			id: id ?? randomUUID(),
			updatedAt: new Date().toISOString(),
		};
		this.quizzes.set(q.id, q);
		return structuredClone(q);
	}
	async deleteQuiz(id: string) {
		if (!this.quizzes.delete(id)) throw new DomainError("Quiz not found.", 404);
	}
	async listRooms() {
		return [...this.rooms.values()].map(summary);
	}
	async createRoom(quiz: QuizInput) {
		let code = roomCode();
		while (this.rooms.has(code)) code = roomCode();
		const room = newRoom(code, quiz);
		this.rooms.set(code, room);
		return structuredClone(room);
	}
	async getRoom(code: string) {
		const r = this.rooms.get(code);
		if (!r) throw new DomainError("Room not found.", 404);
		return structuredClone(r);
	}
	async mutate<T>(code: string, fn: (room: Room) => T) {
		// Synchronous callback and write with no await between, mimicking one atomic transaction.
		const stored = this.rooms.get(code);
		if (!stored) throw new DomainError("Room not found.", 404);
		const room = structuredClone(stored);
		const result = fn(room);
		this.rooms.set(code, room);
		return { room: structuredClone(room), result };
	}
	async due(now: number) {
		return [...this.rooms.values()]
			.filter((r) => r.phase === "question" && r.deadline !== null && r.deadline <= now)
			.map((r) => r.code);
	}
}
