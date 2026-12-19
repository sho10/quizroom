import { createHmac, randomBytes } from "node:crypto";
import { equal } from "./domain.js";
export const COOKIE = "quiz_host";
const MAX_AGE = 24 * 60 * 60;
export function issueHostCookie(key: string, now = Date.now()) {
	const payload = `${Math.floor(now / 1000) + MAX_AGE}.${randomBytes(16).toString("hex")}`;
	return payload + "." + createHmac("sha256", key).update(payload).digest("hex");
}
export function verifyHost(cookie: string | undefined, key: string, now = Date.now()) {
	const token = cookie
		?.split(";")
		.map((x) => x.trim())
		.find((x) => x.startsWith(COOKIE + "="))
		?.slice(COOKIE.length + 1);
	if (!token || !/^\d+\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)) return false;
	const [expiry, nonce, signature] = token.split(".");
	return (
		Number(expiry) > Math.floor(now / 1000) &&
		equal(
			signature,
			createHmac("sha256", key)
				.update(expiry + "." + nonce)
				.digest("hex"),
		)
	);
}
