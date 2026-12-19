import { DomainError, hash } from "./domain.js";
export interface RateLimiter {
	check(key: string, limit: number, seconds: number): Promise<void>;
}
export class RedisLimiter implements RateLimiter {
	constructor(private redis: ReturnType<typeof import("redis").createClient>) {}
	async check(key: string, limit: number, seconds: number) {
		const count = await this.redis.eval(
			"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
			{ keys: ["quiz:limit:" + hash(key)], arguments: [String(seconds)] },
		);
		if (Number(count) > limit)
			throw new DomainError("Too many attempts. Try again shortly.", 429);
	}
}
