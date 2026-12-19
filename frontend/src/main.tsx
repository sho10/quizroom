import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { Language, Quiz, QuizInput } from "../../shared/types.js";
import { api } from "./api";
import { blankQuiz } from "./demo";
import { Brand, type T } from "./ui";
import { Home } from "./Home";
import { Library } from "./Library";
import { Editor } from "./Editor";
import { Live, type Identity } from "./Live";
import { Results } from "./Results";
import "./style.css";
import { Presentation } from "./Presentation";
type Page = "home" | "library" | "editor" | "live" | "results";
function getStored<T>(key: string): T | null {
	try {
		return JSON.parse(sessionStorage.getItem(key) ?? "null");
	} catch {
		return null;
	}
}
const code = location.pathname.match(/^\/present\/([^/]+)\/?$/i)?.[1];
const presenter = code ? { code: code.toUpperCase(), role: "presenter" as const } : null;
function App() {
	const [lang, setLang] = useState<Language>(() =>
		localStorage.getItem("quiz-language") === "ja" ? "ja" : "en",
	);
	const t: T = (en, ja) => (lang === "ja" ? ja : en);
	const [identity, setIdentity] = useState<Identity | null>(() => getStored("quiz-live"));
	const [page, setPage] = useState<Page>(identity ? "live" : "home");
	const [isHost, setIsHost] = useState(false);
	const [edit, setEdit] = useState<Quiz | null>(null);
	const [draft, setDraft] = useState<QuizInput | null>(null);
	const [resultsCode, setResultsCode] = useState("");
	useEffect(() => {
		document.documentElement.lang = lang;
		localStorage.setItem("quiz-language", lang);
	}, [lang]);
	useEffect(() => {
		if (presenter) {
			return
		};
		api<{ authenticated: boolean }>("/host/session")
			.then((r) => setIsHost(r.authenticated))
			.catch(() => {});
	}, []);
	function enter(i: Identity) {
		sessionStorage.setItem("quiz-live", JSON.stringify(i));
		setIdentity(i);
		setPage("live");
	}
	function leave() {
		sessionStorage.removeItem("quiz-live");
		setIdentity(null);
		setPage(isHost ? "library" : "home");
	}
	function editor(q: Quiz | null, template?: QuizInput) {
		setEdit(q);
		setDraft(template ?? null);
		setPage("editor");
	}
	const home = () => {
		if (page === "live") return;
		setPage("home");
	};
	if (presenter) {
		return <Presentation identity={presenter} t={t} lang={lang} setLang={setLang} />
	};
	return (
		<div className="app-shell">
			<header className="topbar">
				<button className="brand-button" onClick={home} aria-label={t("Home", "ホーム")}>
					<Brand />
				</button>
				<nav className="topnav">
					{isHost && page !== "live" && (
						<button className="text-button" onClick={() => setPage("library")}>
							{t("Host workspace", "ホスト画面")}
						</button>
					)}
					<div className="language" aria-label={t("Language", "言語")}>
						<button
							aria-pressed={lang === "en"}
							className={lang === "en" ? "selected" : ""}
							onClick={() => setLang("en")}
						>
							EN
						</button>
						<button
							aria-pressed={lang === "ja"}
							className={lang === "ja" ? "selected" : ""}
							onClick={() => setLang("ja")}
						>
							日本語
						</button>
					</div>
					{isHost && page !== "live" && (
						<button
							className="text-button muted"
							onClick={async () => {
								try {
									await api("/host/logout", "POST");
									setIsHost(false);
									setPage("home");
								} catch {}
							}}
						>
							{t("Sign out", "ログアウト")}
						</button>
					)}
				</nav>
			</header>
			<main className="main">
				{page === "home" && (
					<Home
						t={t}
						isHost={isHost}
						onLogin={() => {
							setIsHost(true);
							setPage("library");
						}}
						onGuest={(i) => enter({ ...i, role: "guest" })}
					/>
				)}
				{page === "library" && (
					<Library
						t={t}
						lang={lang}
						onEdit={editor}
						onHost={(code) => enter({ code, role: "host" })}
						onResults={(code) => {
							setResultsCode(code);
							setPage("results");
						}}
						onLogin={() => {
							setIsHost(false);
							setPage("home");
						}}
					/>
				)}
				{page === "editor" && (
					<Editor
						t={t}
						initial={edit ?? draft ?? blankQuiz()}
						id={edit?.id}
						onBack={() => setPage("library")}
						onSaved={() => setPage("library")}
					/>
				)}
				{page === "live" && identity && (
					<Live
						key={identity.code + identity.role}
						identity={identity}
						lang={lang}
						t={t}
						onLeave={leave}
						onResults={() => {
							setResultsCode(identity.code);
							sessionStorage.removeItem("quiz-live");
							setIdentity(null);
							setPage("results");
						}}
					/>
				)}
				{page === "results" && (
					<Results
						code={resultsCode}
						lang={lang}
						t={t}
						onBack={() => setPage("library")}
					/>
				)}
			</main>
			<footer className="footer">
				<span>{t("Self-hosted live quizzes", "セルフホスト型ライブクイズ")}</span>
				<span>Quizroom</span>
			</footer>
		</div>
	);
}

createRoot(document.getElementById("root")!).render(<App />);
