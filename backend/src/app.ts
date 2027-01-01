import express, { type Request, type Response, type NextFunction } from "express";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Server } from "socket.io";
import { z, ZodError } from "zod";
import type { Ack } from "../../shared/types.js";
import { COOKIE, issueHostCookie, verifyHost } from "./auth.js";
import {
	addPlayer,
	analytics,
	DomainError,
	equal,
	expire,
	findPlayer,
	hostAction,
	resultsCsv,
	submitAnswer,
	view,
} from "./domain.js";
import { answerSchema, actionSchema, codeSchema, guestSchema, quizSchema } from "./validation.js";
import type { Store } from "./store.js";
import type { RateLimiter } from "./rate-limit.js";

interface Config {
	hostKey: string;
	cookieSecret: string;
	origins: string[];
	secureCookie: boolean;
	frontendDir?: string;
	checkHealth: () => Promise<void>;
}
type SocketIdentity = { code: string; role: "host" | "guest" | "presenter"; playerId?: string };
const uuid = z.string().uuid();
const commandSchema = z
	.object({ action: actionSchema, version: z.number().int().nonnegative() })
	.strict();

function publicError(error: unknown) {
	if (error instanceof DomainError) return { status: error.status, error: error.message };
	if (error instanceof ZodError)
		return {
			status: 400,
			error: error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; "),
		};
	if (error instanceof SyntaxError) return { status: 400, error: "Invalid JSON." };
	if (typeof error === "object" && error !== null && "status" in error && error.status === 413)
		return { status: 413, error: "Request is too large." };
	console.error("Request failed:", error);
	return { status: 500, error: "An internal error occurred." };
}

export function createApp(store: Store, limiter: RateLimiter, config: Config) {
	const app = express();
	app.disable("x-powered-by");
	const defaultJson = express.json({ limit: "512kb" });
	const quizJson = express.json({ limit: "4mb" });
	app.use((_req, res, next) => {
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader("X-Frame-Options", "DENY");
		next();
	});
	function allowedOrigin(origin: string | undefined) {
		return !origin || config.origins.includes(origin);
	}
	app.use("/api", (req, res, next) => {
		res.setHeader("Cache-Control", "no-store");
		if (!allowedOrigin(req.get("origin"))) {
			res.status(403).json({ error: "Origin is not allowed." });
			return;
		}
		next();
	});
	const server = createServer(app);
	const io = new Server(server, {
		maxHttpBufferSize: 16384,
		allowRequest: (req, callback) => callback(null, allowedOrigin(req.headers.origin)),
		// Same-origin connections: no wildcard CORS.
		serveClient: false,
	});
	const hasHost = (req: Request) => verifyHost(req.headers.cookie, config.cookieSecret);
	function requireHost(req: Request, _res: Response, next: NextFunction) {
		if (!hasHost(req)) {
			next(new DomainError("Host login required.", 401));
			return;
		}
		next();
	}
	const cookieOptions = {
		httpOnly: true,
		sameSite: "strict" as const,
		secure: config.secureCookie,
		path: "/",
		maxAge: 86400000,
	};

	async function broadcast(code: string) {
		const room = await store.getRoom(code);
		for (const peer of await io.in(code).fetchSockets()) {
			const identity = peer.data.identity as SocketIdentity;
			peer.emit("room:state", view(room, identity.playerId));
		}
	}
	app.get("/api/health", async (_req, res) => {
		await config.checkHealth();
		res.json({ status: "ok" });
	});
	app.get("/api/host/session", (req, res) => {
		res.json({ authenticated: hasHost(req) });
	});
	app.post("/api/host/login", defaultJson, async (req, res) => {
		await limiter.check("host:" + req.ip, 10, 60);
		const key = z
			.object({ key: z.string().min(1).max(256) })
			.strict()
			.parse(req.body).key;
		if (!equal(key, config.hostKey)) throw new DomainError("Incorrect host access key.", 401);
		res.cookie(COOKIE, issueHostCookie(config.cookieSecret), cookieOptions).json({
			authenticated: true,
		});
	});
	app.post("/api/host/logout", (_req, res) => {
		const { maxAge: _, ...options } = cookieOptions;
		res.clearCookie(COOKIE, options).json({ authenticated: false });
	});
	app.get("/api/quizzes", requireHost, async (_req, res) => {
		res.json(await store.listQuizzes());
	});
	app.get("/api/quizzes/:id", requireHost, async (req, res) => {
		res.json(await store.getQuiz(uuid.parse(req.params.id)));
	});
	app.post("/api/quizzes", requireHost, quizJson, async (req, res) => {
		res.status(201).json(await store.saveQuiz(await quizSchema.parseAsync(req.body)));
	});
	app.put("/api/quizzes/:id", requireHost, quizJson, async (req, res) => {
		res.json(
			await store.saveQuiz(await quizSchema.parseAsync(req.body), uuid.parse(req.params.id)),
		);
	});
	app.delete("/api/quizzes/:id", requireHost, async (req, res) => {
		await store.deleteQuiz(uuid.parse(req.params.id));
		res.sendStatus(204);
	});
	app.get("/api/rooms", requireHost, async (_req, res) => {
		res.json(await store.listRooms());
	});
	app.post("/api/rooms", requireHost, defaultJson, async (req, res) => {
		const { quizId } = z.object({ quizId: uuid }).strict().parse(req.body);
		const { id: _, updatedAt: __, ...quiz } = await store.getQuiz(quizId);
		const room = await store.createRoom(quiz);
		res.status(201).json({ code: room.code });
	});
	app.post("/api/rooms/:code/join", defaultJson, async (req, res) => {
		await limiter.check("join:" + req.ip, 60, 60);
		const code = codeSchema.parse(req.params.code);
		const { name } = guestSchema.parse(req.body);
		const { result } = await store.mutate(code, (room) => addPlayer(room, name));
		res.status(201).json({ code, token: result.token, name });
		void broadcast(code).catch(console.error);
	});
	app.get("/api/rooms/:code/analytics", requireHost, async (req, res) => {
		res.json(analytics(await store.getRoom(codeSchema.parse(req.params.code))));
	});
	app.get("/api/rooms/:code/export.csv", requireHost, async (req, res) => {
		const code = codeSchema.parse(req.params.code);
		const csv = resultsCsv(await store.getRoom(code));
		res.attachment("quiz-" + code + "-results.csv")
			.type("text/csv")
			.send("\uFEFF" + csv);
	});
	app.use("/api", (_req, res) => {
		res.status(404).json({ error: "Endpoint not found." });
	});
	if (config.frontendDir) {
		app.use(express.static(config.frontendDir));
		app.get(/.*/, (_req, res) => {
			res.sendFile(resolve(config.frontendDir!, "index.html"));
		});
	}
	app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
		const failure = publicError(error);
		if (failure.status === 413 && _req.path.startsWith("/api/quizzes"))
			failure.error = "Quiz JSON must be at most 4 MiB.";
		res.status(failure.status).json({ error: failure.error });
	});

	io.use(async (socket, next) => {
		try {
			const { code, role, token } = z
				.object({
					code: codeSchema,
					role: z.enum(["host", "guest", "presenter"]),
					token: z.string().max(64).optional(),
				})
				.parse(socket.handshake.auth);
			const room = await store.getRoom(code);
			const identity: SocketIdentity = { code, role };
			if (role === "host") {
				if (!verifyHost(socket.handshake.headers.cookie, config.cookieSecret))
					throw new DomainError("Host login required.", 401);
			} else if (role === "guest") identity.playerId = findPlayer(room, token ?? "").id;
			socket.data.identity = identity;
			next();
		} catch (error) {
			next(new Error(publicError(error).error));
		}
	});
	io.on("connection", async (socket) => {
		const identity = socket.data.identity as SocketIdentity;
		const { code, role, playerId } = identity;
		// Register listeners before joining the room. Every mutation is authorized and serialized in the store.
		socket.on("answer", async (input: unknown, ack?: (result: Ack<null>) => void) => {
			if (typeof ack !== "function") return;
			try {
				if (role !== "guest" || !playerId)
					throw new DomainError("Only participants can answer.", 403);
				await limiter.check("answer:" + code + ":" + playerId, 30, 10);
				const answer = answerSchema.parse(input);
				await store.mutate(code, (room) =>
					submitAnswer(room, playerId, answer.questionId, answer.option, Date.now()),
				);
				ack({ ok: true, data: null });
				void broadcast(code).catch(console.error);
			} catch (error) {
				ack({ ok: false, error: publicError(error).error });
			}
		});
		socket.on("host:action", async (input: unknown, ack?: (result: Ack<null>) => void) => {
			if (typeof ack !== "function") return;
			try {
				if (
					role !== "host" ||
					!verifyHost(socket.handshake.headers.cookie, config.cookieSecret)
				)
					throw new DomainError("Host login required.", 403);
				const command = commandSchema.parse(input);
				await store.mutate(code, (room) =>
					hostAction(room, command.action, command.version, Date.now()),
				);
				ack({ ok: true, data: null });
				void broadcast(code).catch(console.error);
			} catch (error) {
				ack({ ok: false, error: publicError(error).error });
				void broadcast(code).catch(console.error);
			}
		});
		try {
			await socket.join(code);
			socket.emit("room:state", view(await store.getRoom(code), playerId));
		} catch (error) {
			socket.emit("room:error", publicError(error).error);
			socket.disconnect(true);
		}
	});
	// A persisted deadline survives restarts. A late answer is rejected even if this sweep has not executed yet.
	let sweeping = false;
	const timer = setInterval(async () => {
		if (sweeping) return;
		sweeping = true;
		try {
			for (const code of await store.due(Date.now())) {
				const { result } = await store.mutate(code, (room) => expire(room, Date.now()));
				if (result) await broadcast(code);
			}
		} catch (error) {
			console.error("Deadline sweep:", error);
		} finally {
			sweeping = false;
		}
	}, 500);
	timer.unref();
	return {
		app,
		server,
		io,
		stop: async () => {
			clearInterval(timer);
			await new Promise<void>((resolve) => io.close(() => resolve()));
		},
	};
}
