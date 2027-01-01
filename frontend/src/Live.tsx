import { useState, useEffect, useRef, type CSSProperties } from "react";
import { io, type Socket } from "socket.io-client";
import { validAnswerText, maxAnswerLength } from "../../shared/types.js";
import type { GuestIdentity, Language, RoomView, HostAction, Ack } from "../../shared/types.js";
import {
	Button,
	ErrorBox,
	Leaderboard,
	localized,
	format,
	letters,
	accentText,
	TextReveal,
	toggleOption,
	selectionPercent,
	phaseLabel,
	type T,
} from "./ui";
export type Identity = { code: string; role: "host" } | (GuestIdentity & { role: "guest" });
export function useRoom(identity: Identity | { code: string; role: "presenter" }) {
	const [room, setRoom] = useState<RoomView | null>(null),
		[connected, setConnected] = useState(false),
		[error, setError] = useState(""),
		[busy, setBusy] = useState(false);
	const [seconds, setSeconds] = useState(0);
	const socketRef = useRef<Socket | null>(null);
	const clock = useRef({ server: 0, received: 0 });

	useEffect(() => {
		const socket = io({
			auth:
				identity.role !== "guest"
					? { code: identity.code, role: identity.role }
					: { code: identity.code, role: "guest", token: identity.token },
			reconnection: true,
		});
		socketRef.current = socket;
		socket.on("connect", () => {
			setConnected(true);
			setError("");
		});
		socket.on("disconnect", () => {
			setConnected(false);
			setBusy(false);
		});
		socket.on("connect_error", (e) => {
			setConnected(false);
			setError(e.message);
		});
		socket.on("room:error", setError);
		socket.on("room:state", (state: RoomView) => {
			setRoom((previous) => {
				if (previous && state.version < previous.version) return previous;
				clock.current = { server: state.serverNow, received: performance.now() };
				return state;
			});
			setBusy(false);
			setError("");
		});
		return () => {
			socket.disconnect();
			socketRef.current = null;
		};
	}, [identity]);
	useEffect(() => {
		const update = () => {
			setSeconds(
				room?.deadline
					? Math.max(
							0,
							Math.ceil(
								(room.deadline -
									clock.current.server -
									(performance.now() - clock.current.received)) /
									1000,
							),
						)
					: 0,
			);
		};
		update();
		const timer = setInterval(update, 200);
		return () => clearInterval(timer);
	}, [room]);
	return { room, connected, error, busy, seconds, socketRef, setBusy, setError };
}
export function Live({
	identity,
	t,
	lang,
	onLeave,
	onResults,
}: {
	identity: Identity;
	t: T;
	lang: Language;
	onLeave: () => void;
	onResults: () => void;
}) {
	const { room, connected, error, busy, seconds, socketRef, setBusy, setError } =
		useRoom(identity);
	const isHost = identity.role === "host";
	const [draft, setDraft] = useState<{
		key: string;
		values: number[] | string;
		locked?: boolean;
	}>();
	function send(event: string, data: unknown, onSuccess?: () => void) {
		const socket = socketRef.current;
		if (!socket?.connected) return;
		setBusy(true);
		setError("");
		socket.timeout(5000).emit(event, data, (err: Error | null, result?: Ack<null>) => {
			if (err) {
				setBusy(false);
				setError(
					t(
						"Request timed out. Reconnect to check the current state.",
						"タイムアウトしました。再接続して状態を確認してください。",
					),
				);
				socket.disconnect().connect();
				return;
			}
			setBusy(false);
			if (result?.ok) onSuccess?.();
			if (result && !result.ok) {
				setError(result.error);
			}
		});
	}
	const action = (name: HostAction) =>
		room && send("host:action", { action: name, version: room.version });
	const shareUrl = location.origin + "/?room=" + identity.code;
	if (!room)
		return (
			<section className="panel stack">
				<h1>
					{t("Room", "ルーム")} {identity.code}
				</h1>
				<p>{t("Connecting to the live room…", "ルームへ接続中…")}</p>
				<ErrorBox error={error} />
				<Button secondary onClick={onLeave}>
					{t("Back", "戻る")}
				</Button>
				<Button onClick={() => socketRef.current?.connect()}>
					{t("Reconnect", "再接続")}
				</Button>
			</section>
		);
	const reveal = room.phase === "reveal",
		finished = room.phase === "finished",
		q = room.question;
	const multi = q?.type === "multipleSelection";
	const key = room.code + "/" + q?.id;
	const current = draft?.key === key ? draft : undefined;
	const submitted = room.me?.selected ?? (current?.locked ? current.values : undefined);
	const disabled =
		isHost ||
		!connected ||
		busy ||
		room.phase !== "question" ||
		submitted !== undefined ||
		seconds === 0;
	const free = q?.type === "freeText";
	const picks = Array.isArray(current?.values) ? current.values : [];
	const input = typeof current?.values === "string" ? current.values : "";

	const selection = submitted ?? (room.phase === "question" && seconds > 0 ? picks : []);

	return (
		<div
			className="live"
			style={
				{
					"--room-accent": room.branding.accent,
					"--room-on-accent": accentText(room.branding.accent),
				} as CSSProperties
			}
		>
			<div className="live-top">
				<div>
					<button className="text-button back" onClick={onLeave}>
						← {isHost ? t("Workspace", "ホスト画面") : t("Leave room", "退出")}
					</button>
					<h1>{localized(room.title, lang)}</h1>
					{room.branding.name && <p>{room.branding.name}</p>}
				</div>
				<div className="live-meta">
					{isHost && (
						<a
							className="button secondary"
							style={{ textDecoration: "none" }}
							href={"/present/" + room.code}
							target="_blank"
							rel="noopener noreferrer"
						>
							{t("Open Presentation", "プレゼン画面を開く")}
						</a>
					)}
					{room.branding.logo && (
						<img className="logo-preview" src={room.branding.logo} alt="" />
					)}
					<span className="pill">
						<span className={"connection-dot " + (connected ? "online" : "")} />
						{connected ? t("Connected", "接続中") : t("Reconnecting", "再接続中")}
					</span>
					<span className="mono room-label">{room.code}</span>
				</div>
			</div>
			{!connected && (
				<div className="notice">
					{t(
						"Connection lost. Answers are disabled until you reconnect.",
						"接続が切れました。再接続するまで回答できません。",
					)}{" "}
					<button className="text-button" onClick={() => socketRef.current?.connect()}>
						{t("Reconnect", "再接続")}
					</button>
				</div>
			)}
			<ErrorBox error={error} />
			{room.phase === "lobby" ? (
				<div className="live-grid">
					<section className="panel lobby-main">
						<span className="eyebrow">{t("WAITING ROOM", "待機ルーム")}</span>
						<h2>
							{isHost
								? t("Invite your players", "参加者を招待")
								: t("You’re in!", "参加しました！")}
						</h2>
						<p>
							{isHost
								? t(
										"Players join with this room code. Start when everyone is ready.",
										"参加者にルームコードを共有してください。準備ができたら開始します。",
									)
								: t(
										"Wait for the host to start the quiz.",
										"ホストがクイズを開始するまでお待ちください。",
									)}
						</p>
						<div className="big-code">{room.code}</div>
						{isHost && (
							<>
								<label>
									{t("Join link", "参加リンク")}
									<input
										readOnly
										value={shareUrl}
										onFocus={(e) => e.target.select()}
									/>
								</label>
								<p className="muted">
									{t(
										"Share the code and the reachable server address with players.",
										"参加者にコードとアクセス可能なサーバーアドレスを共有してください。",
									)}
								</p>
								<Button
									disabled={!connected || busy || !room.players.length}
									onClick={() => action("start")}
								>
									{t("Start quiz →", "クイズ開始 →")}
								</Button>
							</>
						)}
					</section>
					<section className="panel">
						<div className="section-heading">
							<h2>{t("Players", "参加者")}</h2>
							<span className="count-badge">{room.players.length}</span>
						</div>
						{room.players.length ? (
							room.players.map((p) => (
								<div className="rank-row" key={p.id}>
									<span className="avatar">
										{p.name.slice(0, 1).toUpperCase()}
									</span>
									<strong>{p.name}</strong>
									{p.id === room.me?.id && <small>{t("You", "あなた")}</small>}
								</div>
							))
						) : (
							<p className="muted">
								{t("No one has joined yet.", "参加者はまだいません。")}
							</p>
						)}
					</section>
				</div>
			) : finished ? (
				<div className="live-grid">
					<section className="panel finish-panel">
						<div className="finish-icon">★</div>
						<span className="eyebrow">{t("FINAL RESULTS", "最終結果")}</span>
						<h2>{t("That’s a wrap!", "お疲れさまでした！")}</h2>
						<p>
							{room.players[0]
								? t("Top score: ", "最高得点：") +
									room.players[0].name +
									" · " +
									format(room.players[0].score)
								: ""}
						</p>
						{room.me && (
							<div className="my-score">
								{format(room.me.score)} <small>{t("points", "点")}</small>
							</div>
						)}
						{isHost ? (
							<Button onClick={onResults}>
								{t("View session analytics →", "結果分析を見る →")}
							</Button>
						) : (
							<Button onClick={onLeave}>{t("Return to home", "ホームへ戻る")}</Button>
						)}
					</section>
					<Leaderboard players={room.players} t={t} me={room.me?.id} />
				</div>
			) : (
				<div className="live-grid">
					<section className="panel question-panel">
						<div className="question-top">
							<span className="eyebrow">
								{t("QUESTION", "問題")} {room.index + 1} / {room.questionCount}
							</span>
							<span className="pill">{phaseLabel(room.phase, t)}</span>
						</div>
						<div className="progress-track">
							<div
								style={{
									width: ((room.index + 1) / room.questionCount) * 100 + "%",
								}}
							/>
						</div>
						{room.phase === "question" && q && (
							<div className="timer-row">
								<strong>{seconds}s</strong>
								<div className="timer-bar">
									<div
										style={{
											width:
												Math.max(
													0,
													Math.min(100, (seconds / q.seconds) * 100),
												) + "%",
										}}
									/>
								</div>
							</div>
						)}
						<h2 className="question-title">{q ? localized(q.text, lang) : ""}</h2>
						{q?.image && (
							<img
								className="question-image"
								src={q.image}
								alt={t("Question image", "問題の画像")}
							/>
						)}
						{multi && (
							<p className="muted">
								{t(
									"Select all that apply.",
									"当てはまるものをすべて選んでください。",
								)}
							</p>
						)}
						{free && (
							<>
								{!isHost &&
									(typeof submitted === "string" ? (
										<p className="written-response">
											{t("Your answer", "あなたの回答")} · {submitted}
										</p>
									) : (
										room.phase === "question" && (
											<label>
												{t("Your answer", "あなたの回答")}
												<input
													key={key}
													autoComplete="off"
													maxLength={maxAnswerLength}
													disabled={disabled}
													value={input}
													onChange={(e) =>
														setDraft({ key, values: e.target.value })
													}
												/>
											</label>
										)
									))}
								<TextReveal room={room} t={t} />
							</>
						)}
						{q && !free && (
							<div className="answer-grid">
								{q.options.map((o, i) => {
									const mine = Array.isArray(selection)
										? selection.includes(i)
										: selection === i;
									const correct =
										reveal &&
										(room.correctIndices?.includes(i) ??
											room.correctIndex === i);
									return (
										<button
											key={i}
											className={`answer-card option-${i} ${mine ? "chosen" : ""} ${correct ? "correct" : ""}`}
											disabled={disabled}
											aria-pressed={multi ? mine : undefined}
											onClick={() =>
												multi
													? setDraft({
															key,
															values: toggleOption(picks, i),
														})
													: send("answer", {
															questionId: q.id,
															option: i,
														})
											}
										>
											<span className="answer-letter">{letters[i]}</span>
											<span className="answer-content">
												{localized(o, lang)}
												{reveal && (
													<small>
														{room.distribution?.[i] ?? 0}{" "}
														{multi
															? t("selections", "選択") +
																" (" +
																selectionPercent(room, i) +
																"%)"
															: t("answers", "回答")}
													</small>
												)}
											</span>
											{mine && (
												<span aria-label={t("Your answer", "あなたの回答")}>
													✓
												</span>
											)}
											{correct && <strong>{t("Correct", "正解")}</strong>}
										</button>
									);
								})}
							</div>
						)}
						{isHost ? (
							<div className="controls">
								<span className="muted">
									{room.answeredCount}/{room.players.length}{" "}
									{t("answered", "回答済み")}
								</span>
								{room.phase === "question" && (
									<Button
										secondary
										disabled={!connected || busy}
										onClick={() => action("close")}
									>
										{t("Close answers", "回答を締め切る")}
									</Button>
								)}
								{room.phase === "closed" && (
									<Button
										disabled={!connected || busy}
										onClick={() => action("reveal")}
									>
										{t("Reveal answer →", "正解発表 →")}
									</Button>
								)}
								{reveal && (
									<Button
										secondary
										disabled={!connected || busy}
										onClick={() => action("toggleLeaderboard")}
									>
										{room.showLeaderboard
											? t("Show Answer", "正解を表示")
											: t("Show Leaderboard", "ランキングを表示")}
									</Button>
								)}
								{reveal && (
									<Button
										disabled={!connected || busy}
										onClick={() => action("next")}
									>
										{room.index === room.questionCount - 1
											? t("Finish quiz →", "クイズ終了 →")
											: t("Next question →", "次の問題 →")}
									</Button>
								)}
							</div>
						) : (
							<div className="participant-feedback" role="status">
								{reveal ? (
									submitted === undefined ? (
										t(
											"You did not answer this question.",
											"この問題は未回答です。",
										)
									) : (
										t("Points earned: ", "獲得点：") +
										format(room.me?.points ?? 0)
									)
								) : submitted !== undefined ? (
									t(
										"Answer locked in. Wait for the reveal.",
										"回答を受け付けました。正解発表までお待ちください。",
									)
								) : room.phase === "closed" || seconds === 0 ? (
									t(
										"Time is up. Wait for the reveal.",
										"回答時間終了。正解発表までお待ちください。",
									)
								) : (multi || free) && q ? (
									<Button
										disabled={
											disabled ||
											(free ? !validAnswerText(input) : !picks.length)
										}
										onClick={() =>
											send(
												"answer",
												{ questionId: q.id, option: free ? input : picks },
												() =>
													setDraft((prev) =>
														prev?.key === key
															? { ...prev, locked: true }
															: prev,
													),
											)
										}
									>
										{t("Submit Answer", "回答を送信")}
									</Button>
								) : (
									t("Choose one answer.", "答えを1つ選んでください。")
								)}
							</div>
						)}
					</section>
					<Leaderboard players={room.players} t={t} me={room.me?.id} />
				</div>
			)}
		</div>
	);
}
