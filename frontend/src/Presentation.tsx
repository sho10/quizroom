import { useState, useEffect, type CSSProperties } from "react";
import type { Language } from "../../shared/types.js";
import { useRoom } from "./Live";
import {
	TextReveal,
	selectionPercent,
	accentText,
	format,
	letters,
	localized,
	phaseLabel,
	type T,
} from "./ui";
import "./presentation.css";

export function Presentation({
	identity,
	lang,
	setLang,
	t,
}: {
	identity: { role: "presenter"; code: string };
	lang: Language;
	setLang: (lang: Language) => void;
	t: T;
}) {
	const { room, connected, error, seconds, socketRef } = useRoom(identity);
	const [fullscreen, setFullscreen] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const update = () => setFullscreen(!!document.fullscreenElement);
		document.addEventListener("fullscreenchange", update);
		return () => document.removeEventListener("fullscreenchange", update);
	}, []);
	async function toggleFullscreen() {
		try {
			setFailed(false);
			if (document.fullscreenElement) await document.exitFullscreen();
			else await document.documentElement.requestFullscreen();
		} catch {
			setFailed(true);
		}
	}
	const q = room?.question;
	const final = room?.phase === "finished";
	const board = final || room?.showLeaderboard;
	useEffect(() => {
		window.scrollTo(0, 0);
	}, [board, room?.index]);
	const accent = room?.branding.accent ?? "#3659c9";
	return (
		<main
			className="projection"
			style={{ "--accent": accent, "--contrast": accentText(accent) } as CSSProperties}
		>
			<header>
				{room?.branding.logo && <img src={room.branding.logo} alt="" />}
				<strong>{room?.branding.name || "Quizroom"}</strong>
				{room && (
					<span>
						{t("Players", "参加者")} {room.players.length}
					</span>
				)}
				{room?.phase !== "lobby" && <b>{identity.code}</b>}
				<button onClick={() => setLang(lang === "en" ? "ja" : "en")}>
					{t("日本語", "English")}
				</button>
				{document.fullscreenEnabled && (
					<button onClick={toggleFullscreen}>
						{fullscreen
							? t("Exit fullscreen", "全画面解除")
							: t("Fullscreen", "全画面表示")}
					</button>
				)}
			</header>
			{failed && (
				<p role="alert">{t("Fullscreen unavailable", "全画面表示を利用できません")}</p>
			)}
			{(!connected || error || !room) && (
				<p role="status">
					{error ||
						(room ? t("Reconnecting…", "再接続中…") : t("Connecting…", "接続中…"))}{" "}
					{error && (
						<button onClick={() => socketRef.current?.connect()}>
							{t("Retry", "再試行")}
						</button>
					)}
				</p>
			)}
			{room && (
				<section key={board ? "board" : room.index}>
					{room.phase === "lobby" ? (
						<>
							<h1>{localized(room.title, lang)}</h1>
							<div>
								{t("Join at", "参加はこちら")} {location.host}
							</div>
							<div className="projection-code">{room.code}</div>
							<div>{t("Room code", "ルームコード")}</div>
						</>
					) : board ? (
						<>
							<h1>
								{final
									? t("Final results", "最終結果")
									: t("Leaderboard", "ランキング")}
							</h1>
							<ol>
								{room.players.map((player, i) => (
									<li key={player.id}>
										<b>{i + 1}</b>
										<strong>{player.name}</strong>
										<span>
											{format(player.score)} {t("pts", "点")}
										</span>
									</li>
								))}
							</ol>
						</>
					) : (
						q && (
							<>
								<div className="projection-status">
									<span>
										{room.index + 1} / {room.questionCount}
									</span>
									<strong>{phaseLabel(room.phase, t)}</strong>
									<span>
										{room.answeredCount}/{room.players.length}{" "}
										{t("answered", "回答済み")}
									</span>
									{room.phase === "question" && (
										<b role="timer">
											{seconds}
											{t("s", "秒")}
										</b>
									)}
								</div>
								{room.phase === "question" && (
									<div className="projection-track">
										<div style={{ width: (100 * seconds) / q.seconds + "%" }} />
									</div>
								)}
								<h1>{localized(q.text, lang)}</h1>
								{q?.image && (
									<img
										className="question-image"
										src={q.image}
										alt={t("Question image", "問題の画像")}
									/>
								)}
								{q.type === "multipleSelection" && (
									<strong>
										{t(
											"Select all that apply.",
											"当てはまるものをすべて選んでください。",
										)}
									</strong>
								)}
								{q.type === "freeText" ? (
									room.textReveal ? (
										<TextReveal room={room} t={t} />
									) : (
										<strong>{t("Free Text", "自由記述")}</strong>
									)
								) : (
									<div className="projection-options">
										{q.options.map((option, i) => {
											const count = room.distribution?.[i];
											const correct =
												room.correctIndices?.includes(i) ??
												room.correctIndex === i;
											return (
												<div key={i} className={correct ? "right" : ""}>
													<b>{letters[i]}</b>
													<strong>{localized(option, lang)}</strong>
													{count !== undefined && (
														<span>
															{correct &&
																t("✓ Correct · ", "✓ 正解 · ")}
															{count} ({selectionPercent(room, i)}%)
														</span>
													)}
												</div>
											);
										})}
									</div>
								)}
							</>
						)
					)}
				</section>
			)}
		</main>
	);
}
