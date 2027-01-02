import { useRef, useState, type FormEvent } from "react";
import {
	maxQuestionImageBytes,
	maxAcceptedAnswers,
	maxReferenceLength,
	maxCriteriaLength,
	validWrittenText,
	type FreeTextGrading,
	maxAnswerLength,
	validAnswerText,
	trueFalseOptions,
	type Question,
	type QuizInput,
} from "../../shared/types.js";
import { api } from "./api";
import { blankQuestion } from "./demo";
import { GradingNotice, toggleOption, Button, ErrorBox, msg, letters, type T } from "./ui";
function readImage(file: File) {
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = reject;
		reader.readAsDataURL(file);
	});
}
export function Editor({
	t,
	initial,
	id,
	onBack,
	onSaved,
}: {
	t: T;
	initial: QuizInput;
	id?: string;
	onBack: () => void;
	onSaved: () => void;
}) {
	const [quiz, setQuiz] = useState<QuizInput>(() => ({
		title: structuredClone(initial.title),
		shuffleQuestions: initial.shuffleQuestions ?? false,
		shuffleAnswers: initial.shuffleAnswers ?? false,
		branding: structuredClone(initial.branding),
		questions: structuredClone(initial.questions),
	}));
	const [error, setError] = useState(""),
		[busy, setBusy] = useState(false),
		[translations, setTranslations] = useState(
			initial.questions.some((x) => !!x.text.ja) || !!initial.title.ja,
		);
	const [reading, setReading] = useState(false);
	async function upload(file: File, id: string) {
		const invalid = t(
			"Choose a valid PNG or JPEG up to 500 KiB.",
			"500 KiB以下の有効なPNGまたはJPEGを選択してください。",
		);
		if (file.size > maxQuestionImageBytes || !["image/png", "image/jpeg"].includes(file.type)) {
			setError(invalid);
			return;
		}
		setReading(true);
		try {
			const image = await readImage(file);
			const signature = file.type === "image/png" ? "iVBORw0KGgo" : "/9j/";
			if (!image.startsWith("data:" + file.type + ";base64," + signature)) {
				setError(invalid);
				return;
			}
			const preview = new Image();
			preview.src = image;
			await preview.decode();
			setQuiz((current) => ({
				...current,
				questions: current.questions.map((q) => (q.id === id ? { ...q, image } : q)),
			}));
			setError("");
		} catch {
			setError(invalid);
		} finally {
			setReading(false);
		}
	}
	const written = useRef(new Map<string, FreeTextGrading>());
	function changeMode(i: number, q: Question, ai: boolean) {
		const answers = q.acceptedAnswers ?? [];
		updateQ(i, {
			gradingMode: ai ? "ai" : "exact",
			acceptedAnswers: ai
				? answers.filter((value) => value.trim())
				: answers.length
					? answers
					: [""],
		});
	}
	const choices = useRef(new Map<string, Question>());
	function changeType(i: number, q: Question, type: string) {
		if (q.type === "freeText") {
			const { gradingMode, referenceAnswer, gradingCriteria, acceptedAnswers } = q;
			written.current.set(q.id, {
				gradingMode,
				referenceAnswer,
				gradingCriteria,
				acceptedAnswers,
			});
		} else if (q.type !== "trueFalse") choices.current.set(q.id, q);
		if (type === "freeText") {
			updateQ(i, {
				type,
				options: [],
				...(written.current.get(q.id) ?? { gradingMode: "exact", acceptedAnswers: [""] }),
				correctIndex: undefined,
				correctIndices: undefined,
			});
			return;
		}
		if (type === "trueFalse") {
			updateQ(i, {
				type,
				options: trueFalseOptions,
				acceptedAnswers: undefined,
				gradingMode: undefined,
				referenceAnswer: undefined,
				gradingCriteria: undefined,
				correctIndex: 0,
				correctIndices: undefined,
			});
			return;
		}
		const source = choices.current.get(q.id) ?? (q.type === "freeText" ? blankQuestion() : q);
		const correct = source.correctIndices ?? [source.correctIndex ?? 0];
		updateQ(
			i,
			type === "multipleSelection"
				? {
						type,
						options: source.options,
						acceptedAnswers: undefined,
						gradingMode: undefined,
						referenceAnswer: undefined,
						gradingCriteria: undefined,
						correctIndex: undefined,
						correctIndices: correct,
					}
				: {
						type: "multipleChoice",
						options: source.options,
						acceptedAnswers: undefined,
						gradingMode: undefined,
						referenceAnswer: undefined,
						gradingCriteria: undefined,
						correctIndex: correct[0] ?? 0,
						correctIndices: undefined,
					},
		);
	}
	function updateQ(index: number, patch: Partial<QuizInput["questions"][number]>) {
		setQuiz((q) => ({
			...q,
			questions: q.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)),
		}));
	}
	async function save(e: FormEvent) {
		e.preventDefault();
		if (reading) return;
		const missing = quiz.questions.findIndex(
			(q) =>
				q.gradingMode === "ai" &&
				!validWrittenText(q.referenceAnswer ?? "", maxReferenceLength),
		);
		if (missing >= 0) {
			setError(
				t(
					`Question ${missing + 1} needs a reference answer.`,
					`問題${missing + 1}の模範解答を入力してください。`,
				),
			);
			return;
		}
		const empty = quiz.questions.findIndex(
			(q) =>
				q.type === "freeText" &&
				(q.gradingMode === "ai"
					? q.acceptedAnswers?.some((a) => a.trim() && !validAnswerText(a))
					: !q.acceptedAnswers?.length || !q.acceptedAnswers.every(validAnswerText)),
		);
		if (empty >= 0) {
			setError(
				t(
					`Question ${empty + 1} needs an answer in each field. Remove unused fields.`,
					`問題${empty + 1}の解答を入力し、空欄を削除してください。`,
				),
			);
			return;
		}

		const invalid = quiz.questions.findIndex(
			(q) => q.type === "multipleSelection" && (q.correctIndices?.length ?? 0) < 2,
		);
		if (invalid >= 0) {
			setError(
				t(
					`Question ${invalid + 1} needs at least two correct answers.`,
					`問題${invalid + 1}は正解を2つ以上選んでください。`,
				),
			);
			return;
		}
		setBusy(true);
		setError("");
		try {
			await api(id ? "/quizzes/" + id : "/quizzes", id ? "PUT" : "POST", {
				...quiz,
				questions: quiz.questions.map((q) => {
					if (q.type !== "freeText") return q;
					// Keep hidden AI fields in the editor draft only.
					if (q.gradingMode !== "ai") {
						const { referenceAnswer: _, gradingCriteria: __, ...exact } = q;
						return exact;
					}
					return {
						...q,
						gradingCriteria: q.gradingCriteria?.trim() ? q.gradingCriteria : undefined,
						acceptedAnswers: q.acceptedAnswers?.filter((value) => value.trim()),
					};
				}),
			});
			onSaved();
		} catch (e) {
			setError(msg(e));
		} finally {
			setBusy(false);
		}
	}
	return (
		<form onSubmit={save} className="editor">
			<div className="page-heading">
				<div>
					<button type="button" className="text-button back" onClick={onBack}>
						← {t("Your quizzes", "マイクイズ")}
					</button>
					<h1>{id ? t("Edit quiz", "クイズ編集") : t("Create a quiz", "クイズ作成")}</h1>
					<p>
						{t(
							"Set up your questions, timing and scoring.",
							"質問・制限時間・得点を設定します。",
						)}
					</p>
				</div>
				<Button type="submit" disabled={busy || reading}>
					{busy ? t("Saving…", "保存中…") : t("Save quiz", "保存する")}
				</Button>
			</div>
			<ErrorBox error={error} />
			<section className="panel stack">
				<h2>{t("Quiz details", "クイズ詳細")}</h2>
				<label>
					{t("Quiz title (English)", "クイズタイトル（英語）")}
					<input
						required
						maxLength={120}
						value={quiz.title.en}
						onChange={(e) =>
							setQuiz((q) => ({ ...q, title: { ...q.title, en: e.target.value } }))
						}
					/>
				</label>
				<label className="inline-checkbox">
					<input
						type="checkbox"
						checked={translations}
						onChange={(e) => setTranslations(e.target.checked)}
					/>
					{t("Edit Japanese translations (optional)", "日本語翻訳を編集（任意）")}
				</label>
				{translations && (
					<label>
						{t("Quiz title (Japanese)", "クイズタイトル（日本語）")}
						<input
							maxLength={120}
							value={quiz.title.ja ?? ""}
							onChange={(e) =>
								setQuiz((q) => ({
									...q,
									title: { ...q.title, ja: e.target.value },
								}))
							}
						/>
					</label>
				)}
				<label className="inline-checkbox">
					<input
						type="checkbox"
						checked={quiz.shuffleQuestions}
						onChange={(e) => setQuiz({ ...quiz, shuffleQuestions: e.target.checked })}
					/>
					{t("Shuffle question order", "問題の順番をシャッフル")}
				</label>
				<label className="inline-checkbox">
					<input
						type="checkbox"
						checked={quiz.shuffleAnswers}
						onChange={(e) => setQuiz({ ...quiz, shuffleAnswers: e.target.checked })}
					/>
					{t("Shuffle answer options", "選択肢の順番をシャッフル")}
				</label>
				<div className="form-grid">
					<label>
						{t("Brand name (optional)", "ブランド名（任意）")}
						<input
							maxLength={60}
							value={quiz.branding.name}
							onChange={(e) =>
								setQuiz((q) => ({
									...q,
									branding: { ...q.branding, name: e.target.value },
								}))
							}
						/>
					</label>
					<label>
						{t("Accent colour", "アクセントカラー")}
						<input
							className="color-input"
							type="color"
							value={quiz.branding.accent}
							onChange={(e) =>
								setQuiz((q) => ({
									...q,
									branding: { ...q.branding, accent: e.target.value },
								}))
							}
						/>
					</label>
				</div>
				<label>
					{t(
						"Logo (optional, PNG/JPEG/WebP up to 120 KB)",
						"ロゴ（任意、PNG/JPEG/WebP、120KBまで）",
					)}
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp"
						onChange={(e) => {
							const f = e.target.files?.[0];
							if (!f) return;
							if (
								f.size > 120 * 1024 ||
								!["image/png", "image/jpeg", "image/webp"].includes(f.type)
							) {
								setError(
									t(
										"Choose a supported image under 120 KB.",
										"120KB以下の対応画像を選択してください。",
									),
								);
								return;
							}
							void readImage(f)
								.then((logo) => {
									setQuiz((q) => ({ ...q, branding: { ...q.branding, logo } }));
									setError("");
								})
								.catch(() =>
									setError(t("Cannot read logo.", "ロゴを読み込めません。")),
								);
						}}
					/>
				</label>
				{quiz.branding.logo && (
					<div className="actions">
						<img
							className="logo-preview"
							src={quiz.branding.logo}
							alt={t("Quiz logo", "クイズロゴ")}
						/>
						<Button
							secondary
							onClick={() =>
								setQuiz((q) => ({
									...q,
									branding: { ...q.branding, logo: undefined },
								}))
							}
						>
							{t("Remove logo", "ロゴ削除")}
						</Button>
					</div>
				)}
			</section>
			{quiz.questions.map((q, i) => (
				<section className="panel stack question-editor" key={q.id}>
					<div className="section-heading">
						<h2>
							{t("Question", "問題")} {i + 1}
						</h2>
						<div className="actions">
							<Button
								secondary
								disabled={i === 0}
								onClick={() =>
									setQuiz((v) => {
										const questions = [...v.questions];
										[questions[i - 1], questions[i]] = [
											questions[i],
											questions[i - 1],
										];
										return { ...v, questions };
									})
								}
							>
								↑
							</Button>
							<Button
								secondary
								disabled={i === quiz.questions.length - 1}
								onClick={() =>
									setQuiz((v) => {
										const questions = [...v.questions];
										[questions[i + 1], questions[i]] = [
											questions[i],
											questions[i + 1],
										];
										return { ...v, questions };
									})
								}
							>
								↓
							</Button>
							<Button
								secondary
								disabled={quiz.questions.length === 1}
								onClick={() =>
									setQuiz((v) => ({
										...v,
										questions: v.questions.filter((_, j) => j !== i),
									}))
								}
							>
								{t("Remove", "削除")}
							</Button>
						</div>
					</div>
					<label>
						{t("Question type", "問題形式")}
						<select
							value={q.type ?? "multipleChoice"}
							onChange={(e) => changeType(i, q, e.target.value)}
						>
							<option value="multipleChoice">{t("Multiple Choice", "選択式")}</option>
							<option value="trueFalse">{t("True/False", "正誤式")}</option>
							<option value="multipleSelection">
								{t("Multiple Selection", "複数選択式")}
							</option>
							<option value="freeText">{t("Free Text", "自由記述")}</option>
						</select>
					</label>
					<label>
						{t("Question (English)", "問題（英語）")}
						<textarea
							rows={2}
							required
							maxLength={500}
							value={q.text.en}
							onChange={(e) =>
								updateQ(i, { text: { ...q.text, en: e.target.value } })
							}
						/>
					</label>
					{translations && (
						<label>
							{t("Question (Japanese)", "問題（日本語）")}
							<textarea
								rows={2}
								maxLength={500}
								value={q.text.ja ?? ""}
								onChange={(e) =>
									updateQ(i, { text: { ...q.text, ja: e.target.value } })
								}
							/>
						</label>
					)}
					<label>
						{q.image
							? t("Replace image", "画像を変更")
							: t("Question image (optional)", "問題の画像（任意）")}{" "}
						{t("— PNG/JPEG up to 500 KiB", "（PNG/JPEG、500 KiBまで）")}
						<input
							type="file"
							accept="image/png,image/jpeg"
							disabled={busy || reading}
							onChange={(e) => {
								const file = e.currentTarget.files?.[0];
								e.currentTarget.value = "";
								if (file) void upload(file, q.id);
							}}
						/>
					</label>
					{q.image && (
						<div>
							<img
								className="question-image"
								src={q.image}
								alt={t("Question image", "問題の画像")}
							/>
							<Button
								secondary
								disabled={busy || reading}
								onClick={() => updateQ(i, { image: undefined })}
							>
								{t("Remove image", "画像を削除")}
							</Button>
						</div>
					)}
					{q.type === "freeText" ? (
						<div className="stack">
							<label>
								{t("Grading mode", "採点方式")}
								<select
									value={q.gradingMode ?? "exact"}
									onChange={(e) => changeMode(i, q, e.target.value === "ai")}
								>
									<option value="exact">{t("Exact Match", "完全一致")}</option>
									<option value="ai">{t("AI-Assisted Grading", "AI採点")}</option>
								</select>
							</label>
							{q.gradingMode === "ai" && (
								<>
									<GradingNotice t={t} />
									<label>
										{t("Reference answer (required)", "模範解答（必須）")}
										<textarea
											required
											rows={3}
											maxLength={maxReferenceLength}
											value={q.referenceAnswer ?? ""}
											onChange={(e) =>
												updateQ(i, { referenceAnswer: e.target.value })
											}
										/>
									</label>
									<label>
										{t("Grading criteria (optional)", "採点基準（任意）")}
										<textarea
											rows={3}
											maxLength={maxCriteriaLength}
											value={q.gradingCriteria ?? ""}
											onChange={(e) =>
												updateQ(i, { gradingCriteria: e.target.value })
											}
										/>
									</label>
									<strong>
										{t(
											"Accepted answers for exact matching (optional)",
											"完全一致で正解とする解答（任意）",
										)}
									</strong>
								</>
							)}
							<p className="muted">
								{t(
									"Enter each accepted answer in English or Japanese in a separate field.",
									"英語または日本語の正解を1つずつ入力してください。",
								)}
							</p>
							{q.acceptedAnswers?.map((value, j) => (
								<div className="option-edit" key={j}>
									<label className="option-fields">
										{t("Accepted answer", "正解")} {j + 1}
										<input
											required={q.gradingMode !== "ai"}
											maxLength={maxAnswerLength}
											value={value}
											onChange={(e) =>
												updateQ(i, {
													acceptedAnswers: q.acceptedAnswers?.map(
														(v, k) => (j === k ? e.target.value : v),
													),
												})
											}
										/>
									</label>
									<button
										type="button"
										className="text-button danger"
										disabled={
											q.gradingMode !== "ai" &&
											q.acceptedAnswers?.length === 1
										}
										onClick={() =>
											updateQ(i, {
												acceptedAnswers: q.acceptedAnswers?.filter(
													(_, k) => k !== j,
												),
											})
										}
									>
										{t("Remove", "削除")}
									</button>
								</div>
							))}
							<Button
								secondary
								disabled={q.acceptedAnswers?.length === maxAcceptedAnswers}
								onClick={() =>
									updateQ(i, {
										acceptedAnswers: [...(q.acceptedAnswers ?? []), ""],
									})
								}
							>
								{t("+ Add accepted answer", "＋ 正解を追加")}
							</Button>
						</div>
					) : (
						<>
							<p className="muted">
								{q.type === "multipleSelection"
									? t(
											"Mark at least two correct answers.",
											"正解を2つ以上選んでください。",
										)
									: t(
											"Select the radio button beside the correct answer.",
											"正解の選択肢のラジオボタンを選んでください。",
										)}
							</p>
							{q.options.map((o, j) => (
								<div
									className={
										"option-edit " +
										((q.correctIndices?.includes(j) ?? q.correctIndex === j)
											? "correct-edit"
											: "")
									}
									key={j}
								>
									<input
										aria-label={t("Correct answer", "正解") + " " + letters[j]}
										type={q.type === "multipleSelection" ? "checkbox" : "radio"}
										id={q.id + "-" + j}
										name={"correct-" + q.id}
										checked={
											q.correctIndices?.includes(j) ?? q.correctIndex === j
										}
										onChange={() =>
											updateQ(
												i,
												q.correctIndices
													? {
															correctIndices: toggleOption(
																q.correctIndices,
																j,
															),
														}
													: { correctIndex: j },
											)
										}
									/>
									<span className="letter">{letters[j]}</span>
									{q.type === "trueFalse" ? (
										<label htmlFor={q.id + "-" + j}>
											{t(o.en, o.ja ?? o.en)}
										</label>
									) : (
										<>
											<div className="option-fields">
												<input
													aria-label={
														t("Option", "選択肢") +
														" " +
														letters[j] +
														" (EN)"
													}
													required
													maxLength={200}
													value={o.en}
													onChange={(e) =>
														updateQ(i, {
															options: q.options.map((v, k) =>
																k === j
																	? { ...v, en: e.target.value }
																	: v,
															),
														})
													}
												/>
												{translations && (
													<input
														aria-label={
															t("Option", "選択肢") +
															" " +
															letters[j] +
															" (JA)"
														}
														maxLength={200}
														value={o.ja ?? ""}
														onChange={(e) =>
															updateQ(i, {
																options: q.options.map((v, k) =>
																	k === j
																		? {
																				...v,
																				ja: e.target.value,
																			}
																		: v,
																),
															})
														}
													/>
												)}
											</div>
											<button
												type="button"
												className="text-button danger"
												disabled={q.options.length <= 2}
												onClick={() =>
													updateQ(i, {
														options: q.options.filter(
															(_, k) => k !== j,
														),
														correctIndices: q.correctIndices
															?.filter((k) => k !== j)
															.map((k) => (k > j ? k - 1 : k)),
														correctIndex:
															q.correctIndex === undefined
																? undefined
																: q.correctIndex === j
																	? 0
																	: q.correctIndex > j
																		? q.correctIndex - 1
																		: q.correctIndex,
													})
												}
											>
												{t("Remove", "削除")}
											</button>
										</>
									)}
								</div>
							))}
							{q.type !== "trueFalse" && (
								<Button
									secondary
									disabled={q.options.length === 6}
									onClick={() =>
										updateQ(i, { options: [...q.options, { en: "", ja: "" }] })
									}
								>
									{t("+ Add answer option", "＋ 選択肢を追加")}
								</Button>
							)}
						</>
					)}
					<div className="form-grid three">
						{(
							[
								["seconds", t("Time (seconds)", "制限時間（秒）"), 5, 180],
								["points", t("Base points", "基本得点"), 1, 10000],
								[
									"speedBonus",
									t("Maximum speed bonus", "最大スピードボーナス"),
									0,
									10000,
								],
							] as const
						).map(([key, label, min, max]) => (
							<label key={key}>
								{label}
								<input
									type="number"
									min={min}
									max={max}
									required
									value={q[key]}
									onChange={(e) => updateQ(i, { [key]: e.target.valueAsNumber })}
								/>
							</label>
						))}
					</div>
				</section>
			))}
			<Button
				secondary
				disabled={quiz.questions.length === 40}
				onClick={() =>
					setQuiz((v) => ({ ...v, questions: [...v.questions, blankQuestion()] }))
				}
			>
				{t("+ Add question", "＋ 問題を追加")}
			</Button>
			<ErrorBox error={error} />
			<div className="actions bottom-actions">
				<Button secondary onClick={onBack}>
					{t("Cancel", "キャンセル")}
				</Button>
				<Button type="submit" disabled={busy || reading}>
					{t("Save quiz", "保存する")}
				</Button>
			</div>
		</form>
	);
}
