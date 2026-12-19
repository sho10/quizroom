import { useState, type FormEvent } from "react";
import type { GuestIdentity } from "../../shared/types.js";
import { api } from "./api";
import { Button, ErrorBox, msg, type T } from "./ui";
export function Home({
	t,
	isHost,
	onLogin,
	onGuest,
}: {
	t: T;
	isHost: boolean;
	onLogin: () => void;
	onGuest: (i: GuestIdentity) => void;
}) {
	const [code, setCode] = useState(() => new URLSearchParams(location.search).get("room") ?? "");
	const [name, setName] = useState("");
	const [key, setKey] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [showLogin, setShowLogin] = useState(false);
	async function join(e: FormEvent) {
		e.preventDefault();
		setBusy(true);
		setError("");
		try {
			onGuest(
				await api<GuestIdentity>(
					"/rooms/" + encodeURIComponent(code.trim().toUpperCase()) + "/join",
					"POST",
					{ name },
				),
			);
		} catch (e) {
			setError(msg(e));
		} finally {
			setBusy(false);
		}
	}
	async function login(e: FormEvent) {
		e.preventDefault();
		setBusy(true);
		setError("");
		try {
			await api("/host/login", "POST", { key });
			onLogin();
		} catch (e) {
			setError(msg(e));
		} finally {
			setBusy(false);
		}
	}
	return (
		<div className="landing">
			<section className="intro">
				<div className="intro-emblem" aria-hidden="true">
					<span>?</span>
					<span>✓</span>
					<span>⚡</span>
				</div>
				<h1>
					{t("Good questions.", "いい質問。")}
					<br />
					<em>{t("Great company.", "楽しい時間。")}</em>
				</h1>
				<p>
					{t(
						"Host a live quiz, bring everyone together and see the answers roll in. No participant accounts needed.",
						"ライブクイズを開催して、みんなで楽しみましょう。参加者のアカウント登録は不要です。",
					)}
				</p>
				<button
					className="host-link"
					onClick={() => (isHost ? onLogin() : setShowLogin((v) => !v))}
				>
					{t("I’m hosting a quiz", "クイズを開催する")} <span>→</span>
				</button>
			</section>
			<section className="panel join-panel">
				<span className="eyebrow">{t("PLAYER LOBBY", "参加者ロビー")}</span>
				<h2>{t("Join a live quiz", "ライブクイズに参加")}</h2>
				<p className="muted">
					{t(
						"Enter the six-character code from your host.",
						"ホストから共有された6文字のコードを入力してください。",
					)}
				</p>
				<form onSubmit={join} className="stack">
					<label>
						{t("Room code", "ルームコード")}
						<input
							className="code-input"
							autoComplete="off"
							autoCapitalize="characters"
							maxLength={6}
							minLength={6}
							value={code}
							onChange={(e) => setCode(e.target.value.toUpperCase())}
							placeholder="AB23CD"
							required
						/>
					</label>
					<label>
						{t("Your display name", "表示名")}
						<input
							value={name}
							onChange={(e) => setName(e.target.value)}
							maxLength={30}
							placeholder={t("e.g. Alex", "例：アキ")}
							required
						/>
					</label>
					<ErrorBox error={error && !showLogin ? error : ""} />
					<Button type="submit" disabled={busy}>
						{busy ? t("Joining…", "参加中…") : t("Join room →", "参加する →")}
					</Button>
				</form>
				<div className="join-note">
					{t(
						"Ask your host for a room code to get started.",
						"ルームコードはホストに確認してください。",
					)}
				</div>
			</section>
			{showLogin && !isHost && (
				<section className="panel login-panel">
					<h2>{t("Host sign in", "ホストログイン")}</h2>
					<form onSubmit={login} className="stack">
						<label>
							{t("Host access key", "ホストアクセスキー")}
							<input
								type="password"
								autoComplete="current-password"
								value={key}
								onChange={(e) => setKey(e.target.value)}
								required
							/>
						</label>
						<ErrorBox error={error} />
						<Button type="submit" disabled={busy}>
							{t("Open workspace", "ホスト画面を開く")}
						</Button>
					</form>
				</section>
			)}
		</div>
	);
}
