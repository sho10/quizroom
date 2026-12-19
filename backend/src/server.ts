import { Pool } from "pg";
import { createClient } from "redis";
import { resolve } from "node:path";
import { PostgresStore } from "./store.js";
import { RedisLimiter } from "./rate-limit.js";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3002);
const hostKey = process.env.HOST_ACCESS_KEY;
const cookieSecret = process.env.COOKIE_SECRET;
if (!hostKey || hostKey.length < 8 || !cookieSecret || cookieSecret.length < 24)
	throw new Error("Set HOST_ACCESS_KEY (8+ characters) and COOKIE_SECRET (24+ characters).");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
pool.on("error", (error) => console.error("PostgreSQL:", error.message));
const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
redis.on("error", (error) => console.error("Redis:", error.message));
try {
	await redis.connect();
	const store = new PostgresStore(pool);
	await store.init();
	const origins = (process.env.APP_ORIGIN ?? `http://localhost:${port},http://127.0.0.1:${port}`)
		.split(",")
		.map((s) => s.trim());
	const instance = createApp(store, new RedisLimiter(redis), {
		hostKey,
		cookieSecret,
		origins,
		secureCookie: process.env.SECURE_COOKIE === "true",
		frontendDir: resolve(process.env.FRONTEND_DIR ?? "frontend/dist"),
		checkHealth: async () => {
			await pool.query("SELECT 1");
			await redis.ping();
		},
	});
	instance.server.listen(port, "0.0.0.0", () =>
		console.log(`Quizroom listening on port ${port}`),
	);
	let closing = false;
	for (const signal of ["SIGINT", "SIGTERM"] as const)
		process.on(signal, async () => {
			if (closing) return;
			closing = true;
			await instance.stop();
			await redis.quit();
			await pool.end();
		});
} catch (error) {
	console.error("Startup failed:", error);
	await pool.end();
	if (redis.isOpen) await redis.disconnect();
	process.exitCode = 1;
}
