import type React from "react";
import type { Language, LocalText, PlayerScore, RoomView } from "../../shared/types.js";
export type T = (en: string, ja: string) => string;
export const localized = (value: LocalText, lang: Language) =>
	lang === "ja" && value.ja?.trim() ? value.ja : value.en;
export const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const format = (n: number) => n.toLocaleString();
export function toggleOption(values: number[], index: number) {
	return values.includes(index) ? values.filter((i) => i !== index) : [...values, index];
}
export function selectionPercent(room: RoomView, index: number) {
	const total = room.distribution?.reduce((sum, count) => sum + count, 0) ?? 0;
	return total ? Math.round((100 * (room.distribution?.[index] ?? 0)) / total) : 0;
}
export const letters = "ABCDEF";
export function accentText(hex: string) {
	const rgb = [1, 3, 5]
		.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
		.map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
	const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
	return luminance > 0.179 ? "#111827" : "#ffffff";
}
export function GradingNotice({ t }: { t: T }) {
	return (
		<p className="muted">
			{t(
				"AI-assisted grading is not available yet. You can save this quiz. Switch all AI-assisted questions to Exact Match to host it.",
				"AI採点はまだ利用できません。クイズは保存できます。開催するには、AI採点の問題をすべて完全一致に変更してください。",
			)}
		</p>
	);
}
export function TextReveal({ room, t }: { room: RoomView; t: T }) {
	const result = room.textReveal;
	if (!result) return null;
	return (
		<div className="text-reveal">
			<strong>{t("Accepted answers", "正解例")}</strong>
			<ul>
				{result.acceptedAnswers.map((answer, i) => (
					<li key={i}>{answer}</li>
				))}
			</ul>
			<p>
				{t("Correct", "正解")} {result.correct} · {t("Incorrect", "不正解")}{" "}
				{result.incorrect}
			</p>
		</div>
	);
}
export function Button({
	children,
	onClick,
	secondary = false,
	disabled = false,
	type = "button",
}: {
	children: React.ReactNode;
	onClick?: () => void;
	secondary?: boolean;
	disabled?: boolean;
	type?: "button" | "submit";
}) {
	return (
		<button
			className={secondary ? "button secondary" : "button primary"}
			onClick={onClick}
			disabled={disabled}
			type={type}
		>
			{children}
		</button>
	);
}
export function ErrorBox({ error }: { error: string }) {
	return error ? (
		<div className="error" role="alert">
			{error}
		</div>
	) : null;
}
export function Brand() {
	return (
		<span className="brand">
			<span className="brand-mark" aria-hidden="true">
				Q<span>·</span>
			</span>
			quizroom<span className="brand-dot">.</span>
		</span>
	);
}
export function phaseLabel(phase: RoomView["phase"], t: T) {
	return {
		lobby: t("Lobby", "ロビー"),
		question: t("Question open", "回答受付中"),
		closed: t("Answers closed", "回答締切"),
		reveal: t("Results", "正解発表"),
		finished: t("Finished", "終了"),
	}[phase];
}
export function Leaderboard({ players, t, me }: { players: PlayerScore[]; t: T; me?: string }) {
	return (
		<section className="panel leaderboard">
			<h2>{t("Leaderboard", "ランキング")}</h2>
			{players.length === 0 ? (
				<p className="muted">{t("Waiting for players", "参加者を待機中")}</p>
			) : (
				players.map((p, i) => (
					<div className={"rank-row " + (me === p.id ? "my-rank" : "")} key={p.id}>
						<span className={"rank rank-" + i}>{i + 1}</span>
						<span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span>
						<strong>
							{p.name}
							{me === p.id ? " · " + t("You", "あなた") : ""}
						</strong>
						<span className="score">
							{format(p.score)} <small>{t("pts", "点")}</small>
						</span>
					</div>
				))
			)}
		</section>
	);
}
