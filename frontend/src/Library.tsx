import { useState, useEffect, type CSSProperties } from "react";
import { hasAiGrading } from "../../shared/types.js";
import type { Quiz, QuizInput, RoomSummary, Language } from "../../shared/types.js";
import { api } from "./api";
import { demoQuiz } from "./demo";
import { GradingNotice, Button, ErrorBox, localized, msg, phaseLabel, type T } from "./ui";
export function Library({
	t,
	lang,
	onEdit,
	onHost,
	onResults,
	onLogin,
}: {
	t: T;
	lang: Language;
	onEdit: (q: Quiz | null, template?: QuizInput) => void;
	onHost: (code: string) => void;
	onResults: (code: string) => void;
	onLogin: () => void;
}) {
	const [quizzes, setQuizzes] = useState<Quiz[]>([]),
		[rooms, setRooms] = useState<RoomSummary[]>([]);
	const [error, setError] = useState(""),
		[busy, setBusy] = useState(true),
		[actionBusy, setActionBusy] = useState(false);
	const load = async () => {
		setBusy(true);
		try {
			const [q, r] = await Promise.all([
				api<Quiz[]>("/quizzes"),
				api<RoomSummary[]>("/rooms"),
			]);
			setQuizzes(q);
			setRooms(r);
			setError("");
		} catch (e) {
			setError(msg(e));
		} finally {
			setBusy(false);
		}
	};
	useEffect(() => {
		void load();
	}, []);
	async function act(fn: () => Promise<void>) {
		setActionBusy(true);
		setError("");
		try {
			await fn();
		} catch (e) {
			setError(msg(e));
		} finally {
			setActionBusy(false);
		}
	}
	return (
		<>
			<div className="page-heading">
				<div>
					<span className="eyebrow">{t("HOST WORKSPACE", "ホスト画面")}</span>
					<h1>{t("Your quizzes", "マイクイズ")}</h1>
					<p>
						{t(
							"Create an experience, open a room and invite your players.",
							"クイズを作成してルームを開き、参加者を招待しましょう。",
						)}
					</p>
				</div>
				<div className="actions">
					<Button secondary onClick={() => onEdit(null, demoQuiz())}>
						{t("Use sample quiz", "サンプルを使う")}
					</Button>
					<Button onClick={() => onEdit(null)}>{t("+ New quiz", "＋ 新規クイズ")}</Button>
				</div>
			</div>
			<ErrorBox error={error} />
			{error === "Host login required." && (
				<Button onClick={onLogin}>{t("Sign in", "ログイン")}</Button>
			)}
			{busy ? (
				<p className="muted">{t("Loading quizzes…", "読み込み中…")}</p>
			) : !quizzes.length ? (
				<div className="panel empty">
					<span className="empty-icon">＋</span>
					<h2>{t("Your first quiz starts here", "最初のクイズを作成")}</h2>
					<p>
						{t(
							"Create your own questions or try the sample quiz.",
							"質問を作成するか、サンプルをお試しください。",
						)}
					</p>
					<Button onClick={() => onEdit(null, demoQuiz())}>
						{t("Try the sample", "サンプルを試す")}
					</Button>
				</div>
			) : (
				<div className="quiz-grid">
					{quizzes.map((q) => (
						<article className="panel quiz-card" key={q.id}>
							<div
								className="quiz-card-top"
								style={{ "--quiz-accent": q.branding.accent } as CSSProperties}
							>
								<span>?</span>
								{q.branding.logo && <img src={q.branding.logo} alt="" />}
							</div>
							<div className="quiz-card-body">
								<span className="eyebrow">
									{q.questions.length} {t("QUESTIONS", "問")}
								</span>
								<h2>{localized(q.title, lang)}</h2>
								<p>
									{t("Updated", "更新")}{" "}
									{new Date(q.updatedAt).toLocaleDateString(lang)}
								</p>
								{hasAiGrading(q) && <GradingNotice t={t} />}
								<div className="actions">
									<Button
										disabled={actionBusy || hasAiGrading(q)}
										onClick={() =>
											void act(async () => {
												onHost(
													(
														await api<{ code: string }>(
															"/rooms",
															"POST",
															{ quizId: q.id },
														)
													).code,
												);
											})
										}
									>
										{t("Host live →", "開催する →")}
									</Button>
									<Button secondary onClick={() => onEdit(q)}>
										{t("Edit", "編集")}
									</Button>
								</div>
								<div className="card-links">
									<button
										className="text-button"
										disabled={actionBusy}
										onClick={() =>
											void act(async () => {
												const { id: _, updatedAt: __, ...copy } = q;
												await api("/quizzes", "POST", {
													...copy,
													title: {
														en: q.title.en.slice(0, 110) + " (copy)",
														ja: q.title.ja
															? q.title.ja.slice(0, 110) +
																"（コピー）"
															: undefined,
													},
												});
												await load();
											})
										}
									>
										{t("Duplicate", "複製")}
									</button>
									<button
										className="text-button danger"
										disabled={actionBusy}
										onClick={() => {
											if (
												confirm(
													t(
														"Delete this quiz? Existing sessions will be kept.",
														"このクイズを削除しますか？セッション履歴は残ります。",
													),
												)
											)
												void act(async () => {
													await api("/quizzes/" + q.id, "DELETE");
													await load();
												});
										}}
									>
										{t("Delete", "削除")}
									</button>
								</div>
							</div>
						</article>
					))}
				</div>
			)}
			<div className="section-heading">
				<div>
					<h2>{t("Session history", "セッション履歴")}</h2>
					<p>
						{t(
							"Resume a live room or review completed results.",
							"ルームを再開したり、終了したクイズの結果を確認できます。",
						)}
					</p>
				</div>
				<Button secondary onClick={() => void load()} disabled={busy}>
					{t("Refresh", "更新")}
				</Button>
			</div>
			<div className="panel table-wrap">
				<table>
					<thead>
						<tr>
							<th>{t("Quiz", "クイズ")}</th>
							<th>{t("Room", "ルーム")}</th>
							<th>{t("Players", "参加者")}</th>
							<th>{t("Status", "状態")}</th>
							<th>{t("Created", "作成日時")}</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{rooms.map((r) => (
							<tr key={r.code}>
								<td>
									<strong>{localized(r.title, lang)}</strong>
								</td>
								<td className="mono">{r.code}</td>
								<td>{r.participants}</td>
								<td>
									<span
										className={"pill " + (r.phase === "finished" ? "done" : "")}
									>
										{phaseLabel(r.phase, t)}
									</span>
								</td>
								<td>{new Date(r.createdAt).toLocaleDateString(lang)}</td>
								<td>
									<button
										className="text-button"
										onClick={() =>
											r.phase === "finished"
												? onResults(r.code)
												: onHost(r.code)
										}
									>
										{r.phase === "finished"
											? t("Results →", "結果 →")
											: t("Resume →", "再開 →")}
									</button>
								</td>
							</tr>
						))}
					</tbody>
				</table>
				{!rooms.length && (
					<p className="muted empty-line">
						{t("No sessions yet.", "セッションはまだありません。")}
					</p>
				)}
			</div>
		</>
	);
}
