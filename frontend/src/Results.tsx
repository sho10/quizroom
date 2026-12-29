import { useEffect, useState } from "react";
import type { Analytics, Language } from "../../shared/types.js";
import { api } from "./api";
import { Button, ErrorBox, Leaderboard, localized, msg, format, type T } from "./ui";
export function Results({
	code,
	t,
	lang,
	onBack,
}: {
	code: string;
	t: T;
	lang: Language;
	onBack: () => void;
}) {
	const [data, setData] = useState<Analytics | null>(null),
		[error, setError] = useState("");
	useEffect(() => {
		api<Analytics>("/rooms/" + code + "/analytics")
			.then(setData)
			.catch((e) => setError(msg(e)));
	}, [code]);
	return (
		<>
			<div className="page-heading">
				<div>
					<button className="text-button back" onClick={onBack}>
						← {t("Workspace", "ホスト画面")}
					</button>
					<h1>{t("Session results", "セッション結果")}</h1>
					<p>{data ? localized(data.title, lang) : code}</p>
				</div>
				{data && (
					<a className="button primary" href={"/api/rooms/" + code + "/export.csv"}>
						{t("Download CSV ↓", "CSVダウンロード ↓")}
					</a>
				)}
			</div>
			<ErrorBox error={error} />
			{!data && !error && <p>{t("Loading results…", "読み込み中…")}</p>}
			{data && (
				<>
					<div className="metric-grid">
						{[
							[t("Participants", "参加者"), format(data.participants)],
							[t("Answers", "回答数"), format(data.answers)],
							[t("Accuracy", "正答率"), (data.accuracy * 100).toFixed(1) + "%"],
							[
								t("Avg. response", "平均回答時間"),
								data.averageResponseMs === null
									? "—"
									: (data.averageResponseMs / 1000).toFixed(1) + " s",
							],
						].map(([label, value]) => (
							<section className="panel metric" key={label}>
								<span className="muted">{label}</span>
								<strong>{value}</strong>
							</section>
						))}
					</div>
					<div className="live-grid">
						<section className="panel">
							<h2>{t("Question performance", "問題別の成績")}</h2>
							{data.questions.map((q, i) => (
								<div className="question-stat" key={q.id}>
									<div>
										<strong>
											{i + 1}. {localized(q.text, lang)}
										</strong>
										<span>
											{q.answers
												? Math.round((q.correct / q.answers) * 100)
												: 0}
											%
										</span>
									</div>
									<div className="progress-track">
										<div
											style={{
												width:
													(q.answers
														? (q.correct / q.answers) * 100
														: 0) + "%",
											}}
										/>
									</div>
									<p className="muted">
										{q.correct}/{q.answers} {t("correct answers", "正解")} ·{" "}
										{q.averageResponseMs === null
											? "—"
											: (q.averageResponseMs / 1000).toFixed(1) + " s"}
									</p>
									{q.responses && q.responses.length > 0 && (
										<details>
											<summary>{t("Written answers", "記述回答")}</summary>
											{q.responses.map((r) => (
												<p className="written-response" key={r.playerId}>
													<strong>
														{
															data.leaderboard.find(
																(p) => p.id === r.playerId,
															)?.name
														}
													</strong>{" "}
													·{" "}
													{r.correct
														? t("Correct", "正解")
														: t("Incorrect", "不正解")}{" "}
													· {(r.responseMs / 1000).toFixed(1)} s<br />
													{r.text}
												</p>
											))}
										</details>
									)}
								</div>
							))}
						</section>
						<Leaderboard players={data.leaderboard} t={t} />
					</div>
				</>
			)}
		</>
	);
}
