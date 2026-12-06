import { useState, useRef, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Atom, FlaskConical, Dna, Calculator, LayoutGrid,
  ClipboardCheck, Calendar, Settings, Mic,
  Paperclip, Camera, Send, PlayCircle, Crown,
  ChevronDown, Copy, Check,
  ChevronLeft, ChevronRight, Plus, MessageSquare, Menu,
  BookMarked, Timer, CheckCircle2, XCircle, RotateCcw, FileQuestion, Target, Flame, Award, Sparkles, HelpCircle, Search, Sigma, TrendingUp, Brain, Zap,
  Volume2, VolumeX, Loader2, Phone, Presentation, School,
} from "lucide-react";
import { doc, getDoc, setDoc, updateDoc, increment, collection, addDoc, deleteDoc, query, orderBy, limit, getDocs } from "firebase/firestore";
import { db, signInWithGooglePopup } from "./Login.jsx";
import { authHeaders } from "./apiAuth.js";
import {
  GUEST_FREE_QUESTIONS, GUEST_LIMIT_CODE, GUEST_LIMIT_TITLE, GUEST_LIMIT_SUBTITLE, GUEST_REMAINING_HEADER,
} from "../lib/guestQuota.js";
import { STORED_PYQ_PAPERS } from "./data/pyqPapers.js";
import { FORMULA_BANK } from "./data/formulaBank.js";
import { predictNeetRank, predictJeeRank, predictKcetRank } from "./data/rankData.js";
import { PUC_SYLLABUS } from "./data/pucSyllabus.js";
import AvatarWidget, { ReactiveFace, AvatarKeyframes, INK } from "./AvatarWidget.jsx";
import VoiceCallModal from "./VoiceCallModal.jsx";
import DoubtDeskBanner from "./components/DoubtDeskBanner.jsx";
import AiLecture from "./AiLecture.jsx";
import { renderFormula } from "./renderFormula.jsx";
import CollegeHub from "./CollegeHub.jsx";
import Tricks from "./Tricks.jsx";
import { callCollege } from "./collegeApi.js";
import { NoticeBanner, NoticeBell, useNotices } from "./NoticeBanner.jsx";
import ReportProblem from "./ReportProblem.jsx";

const MODELS = {
  // gemini: { id: "gemini", label: "Gemini", freeLimit: 20, period: "day", upgradable: false }, // paused — re-add to MODEL_ORDER when ready
  haiku: { id: "haiku", label: "Haiku", freeLimit: 20, period: "day", priceDisplay: "₹49/month", upgradable: true },
  sonnet: { id: "sonnet", label: "Sonnet", freeLimit: 2, period: "month", priceDisplay: "₹249/month", upgradable: true },
  ibuddie: { id: "ibuddie", label: "iBuddie (Local)", freeLimit: Infinity, period: "day", upgradable: false },
};
// MODEL_ORDER drives paid-subscription UI only (pricing cards, cancel-subscription panel, "pro user" checks) — keep it limited to upgradable tiers.
const MODEL_ORDER = ["haiku", "sonnet"];
// SELECTABLE_MODELS drives the model picker dropdown — every model a student can actually choose, paid or free/local.
const SELECTABLE_MODELS = [...MODEL_ORDER, "ibuddie"];

const SUBJECTS = [
  { id: "general", label: "General", color: "#B8860B", icon: LayoutGrid },
  { id: "physics", label: "Physics", color: "#B8860B", icon: Atom },
  { id: "chemistry", label: "Chemistry", color: "#B8860B", icon: FlaskConical },
  { id: "biology", label: "Biology", color: "#B8860B", icon: Dna },
  { id: "math", label: "Mathematics", color: "#B8860B", icon: Calculator },
];

const EXAMS = ["NEET", "JEE", "KCET", "Boards"];

const VIVA_PURPOSES = [
  { id: "neet", label: "NEET" },
  { id: "jee", label: "JEE" },
  { id: "kcet", label: "KCET" },
  { id: "boards", label: "Boards" },
  { id: "college", label: "College Viva" },
  { id: "interview", label: "Interview Prep" },
];

// Real, checkable milestones based on actual activity — no vanity numbers.
// Returns YYYY-MM-DD for the user's actual LOCAL calendar day — never use toISOString()
// for this, since that's always UTC and would miscalculate "today" for IST (UTC+5:30)
// users during a real window of hours, silently breaking streaks that shouldn't break.
function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const BADGE_DEFS = [
  { id: "streak_3", label: "3-Day Streak", emoji: "🔥", check: (s) => s.streak.longest >= 3 },
  { id: "streak_7", label: "7-Day Streak", emoji: "🔥", check: (s) => s.streak.longest >= 7 },
  { id: "streak_14", label: "14-Day Streak", emoji: "🔥", check: (s) => s.streak.longest >= 14 },
  { id: "streak_30", label: "30-Day Streak", emoji: "🔥", check: (s) => s.streak.longest >= 30 },
  { id: "doubts_10", label: "10 Doubts Solved", emoji: "💡", check: (s) => s.totalDoubts >= 10 },
  { id: "doubts_50", label: "50 Doubts Solved", emoji: "💡", check: (s) => s.totalDoubts >= 50 },
  { id: "doubts_100", label: "100 Doubts Solved", emoji: "🧠", check: (s) => s.totalDoubts >= 100 },
  { id: "first_test", label: "First Mock Test", emoji: "📝", check: (s) => s.totalTests >= 1 },
  { id: "tests_10", label: "10 Mock Tests", emoji: "📝", check: (s) => s.totalTests >= 10 },
  { id: "perfect_score", label: "Perfect Score", emoji: "⭐", check: (s) => s.hasPerfectScore },
  { id: "first_study_session", label: "First Focus Session", emoji: "📚", check: (s) => s.totalStudyMinutes >= 1 },
  { id: "focus_5hr", label: "5 Hours Focused", emoji: "📚", check: (s) => s.totalStudyMinutes >= 300 },
  { id: "focus_20hr", label: "20 Hours Focused", emoji: "🏆", check: (s) => s.totalStudyMinutes >= 1200 },
];
const ACCENT = "#17140F"; // landing page's "ink"
const GREEN = "#2F6B4A"; // landing page's checkmark green

// Direct links to the actual original PDF papers (unprocessed, exactly as printed),
// hosted in the ibuddie-pyq GitHub repo. Keyed as `${exam}_${year}_${setNumber}`.
const STORED_PDF_PAPERS = {
  "NEET_2026_50": "https://raw.githubusercontent.com/anilkumaruk/ibuddie-pyq/main/neet%202026%20set%2050.pdf",
  "NEET_2026_60": "https://raw.githubusercontent.com/anilkumaruk/ibuddie-pyq/main/neet%202026%20set%2060.pdf",
  "NEET_2026_70": "https://raw.githubusercontent.com/anilkumaruk/ibuddie-pyq/main/neet%202026%20set%2070.pdf",
  "NEET_2026_80": "https://raw.githubusercontent.com/anilkumaruk/ibuddie-pyq/main/neet%202026%20set%2080.pdf",
};

const NAV_ITEMS = [
  { key: "doubt", label: "Doubt Desk", icon: ClipboardCheck },
  { key: "studywithme", label: "Study With Me", icon: Timer },
  { key: "voiceviva", label: "Voice Viva", icon: Mic },
  { key: "ailecture", label: "AI Lecture", icon: Presentation },
  { key: "mocktest", label: "Daily Mock Test", icon: Calendar },
  { key: "topics", label: "Important Topics", icon: BookMarked },
  { key: "pyq", label: "PYQ Bank", icon: FileQuestion },
  { key: "studyplan", label: "Study Plan", icon: Target },
  { key: "formulas", label: "Formula Bank", icon: Sigma },
  { key: "tricks", label: "Tricks & Shortcuts", icon: Zap },
  { key: "rankpredictor", label: "Rank Predictor", icon: TrendingUp },
  { key: "revision", label: "Revision Reminders", icon: Brain },
  { key: "college", label: "My College", icon: School },
];

// The URL is the source of truth for which module is open. Every `view` value already used
// throughout this file (see NAV_ITEMS above and the `view === "..."` render blocks below) maps
// to exactly one canonical path here; VIEW_TO_PATH is what `setView()` navigates to, and its
// inverse is how the current `view` is derived from location.pathname on every render — so a
// direct link, a refresh, or the browser's Back/Forward buttons all resolve the same way a
// sidebar click does. Only the first path segment is matched (see `view` below), so a future
// deep route like "/ai-lecture/physics/laws-of-motion" already resolves to the "ailecture"
// module without any change here.
const VIEW_TO_PATH = {
  doubt: "/doubt-desk",
  studywithme: "/study-with-me",
  voiceviva: "/voice-viva",
  ailecture: "/ai-lecture",
  mocktest: "/mock-test",
  topics: "/important-topics",
  pyq: "/pyq-bank",
  studyplan: "/study-plan",
  formulas: "/formula-bank",
  tricks: "/tricks",
  rankpredictor: "/rank-predictor",
  revision: "/revision-reminders",
  college: "/my-college", // class invite links land here as /my-college?join=CODE
};
// Firestore data each page needs beyond what every page loads (profile + chat history).
// Fetched the first time one of these pages opens instead of on every app start.
const VIEW_DATA = {
  mocktest: ["mockTests"],
  studyplan: ["mockTests", "studyPlan"],
  revision: ["mockTests", "topicReviews"],
  studywithme: ["studyPlan"],
};

const SEGMENT_TO_VIEW = Object.fromEntries(
  Object.entries(VIEW_TO_PATH).map(([view, path]) => [path.slice(1), view])
);

function parseReply(raw) {
  const lines = raw.split("\n");
  let topic = "";
  let difficulty = "";
  let body = raw;
  const topicLine = lines.find((l) => l.trim().toUpperCase().startsWith("TOPIC:"));
  const diffLine = lines.find((l) => l.trim().toUpperCase().startsWith("DIFFICULTY:"));
  if (topicLine) topic = topicLine.split(":").slice(1).join(":").trim();
  if (diffLine) difficulty = diffLine.split(":").slice(1).join(":").trim();
  if (topicLine || diffLine) {
    body = lines.filter((l) => l !== topicLine && l !== diffLine).join("\n").trim();
  }
  return { topic, difficulty, body };
}

function timeAgo(ts) {
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default function App({ user: authUser, onLogout, onExitGuest }) {
  const isGuest = !!authUser?.isGuest;
  // A guest session is deliberately throwaway: nothing is written to, or read from, their
  // Firestore profile. Every persistence path in this file is already keyed off
  // `user?.uid`, so withholding the uid from guests switches all of it off at once —
  // without touching a single rule that applies to signed-in users.
  const user = isGuest ? { ...authUser, uid: null } : authUser;

  const [subject, setSubject] = useState("general");
  const [exam, setExam] = useState("NEET");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window !== "undefined" ? window.innerWidth > 768 : true));
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" ? window.innerWidth <= 768 : false));
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(null); // null | "new" | "mine"
  const [supportUnread, setSupportUnread] = useState(false); // set by the admin panel when the team replies
  const notices = useNotices(exam);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(() => {
    try {
      return localStorage.getItem("ibuddie_wake_word") === "true";
    } catch {
      return false;
    }
  });
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("ibuddie_theme") || "light";
    } catch {
      return "light";
    }
  });
  const wakeRecognitionRef = useRef(null);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceLang, setVoiceLang] = useState("en-IN"); // "en-IN" | "kn-IN" — language for voice input
  const [speakingIndex, setSpeakingIndex] = useState(null); // index of the assistant message currently reading aloud (loading OR playing)
  const [loadingIndex, setLoadingIndex] = useState(null); // index of the message whose Sarvam audio is still being generated (before playback actually starts)
  const [attachedImage, setAttachedImage] = useState(null); // { mediaType, data, previewUrl }
  const [conversations, setConversations] = useState([]); // loaded from Firestore once the user is known — see loadConversations effect
  const [selectedModel, setSelectedModel] = useState("haiku"); // "haiku" | "sonnet" | "ibuddie" (gemini paused for now)
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState(null); // index of the message whose Copy button was just clicked
  const [historySearchQuery, setHistorySearchQuery] = useState("");
  const [copiedCodeKey, setCopiedCodeKey] = useState(null); // "messageIndex-segmentIndex" of the code block just copied
  const [usageCounts, setUsageCounts] = useState({ gemini: 0, haiku: 0, sonnet: 0, ibuddie: 0 });
  const [subscriptions, setSubscriptions] = useState({
    haiku: { active: false, expiresAt: 0 },
    sonnet: { active: false, expiresAt: 0 },
  });
  const [streakData, setStreakData] = useState({ current: 0, longest: 0, lastActiveDate: null });
  const [xp, setXp] = useState(0);
  const [badges, setBadges] = useState([]); // array of earned badge ids
  const [newBadgeToast, setNewBadgeToast] = useState(null); // badge just earned, shown briefly
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  // Guest allowance. The server (api/ask.js + api/guest-quota.js) is the authority; this is
  // only so the prompt appears instantly instead of after a wasted round trip. It's seeded
  // optimistically and then corrected by the X-Guest-Remaining header on every answer.
  const [guestRemaining, setGuestRemaining] = useState(GUEST_FREE_QUESTIONS);
  const [guestLimitOpen, setGuestLimitOpen] = useState(false);
  const [guestGoogleBusy, setGuestGoogleBusy] = useState(false);
  const [guestLimitError, setGuestLimitError] = useState("");
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeModel, setUpgradeModel] = useState(null); // which model triggered the paywall
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(null); // "haiku" | "sonnet" | null while a cancel request is in flight
  // `view` used to be its own useState — it's now derived from the URL (see VIEW_TO_PATH /
  // SEGMENT_TO_VIEW above) so the browser's address bar, Back/Forward, and refresh all stay in
  // sync with which module is open. Only the first path segment is matched, so "/" and any
  // unrecognized path both fall back to "doubt" (the existing default/home module), and a
  // future deep path like "/ai-lecture/physics/laws-of-motion" already resolves to "ailecture".
  // Every other read of `view` in this file (NAV_ITEMS highlighting, the header label, the
  // per-module render blocks) is unchanged — this is a drop-in replacement for the old
  // useState pair, not a restructure of how modules are rendered.
  const location = useLocation();
  const navigate = useNavigate();
  const view = SEGMENT_TO_VIEW[location.pathname.split("/")[1] || ""] ?? "doubt";
  function setView(key) {
    const path = VIEW_TO_PATH[key];
    if (path && path !== location.pathname) navigate(path);
  }
  const [trickSeed, setTrickSeed] = useState(null); // { text, n } — question handed from Doubt Desk to Tricks
  const [collegeInvites, setCollegeInvites] = useState(0); // pending class invites from a teacher — shows a dot on My College
  const [mockTest, setMockTest] = useState({
    status: "setup", // "setup" | "loading" | "active" | "results"
    count: 5, questions: [], currentIndex: 0, answers: {}, timeLeft: 0, score: 0,
  });
  const [mockTestMode, setMockTestMode] = useState("full"); // "full" | "chapter"
  const [mockTestChapter, setMockTestChapter] = useState("");
  const [mockTestPucYear, setMockTestPucYear] = useState("2nd"); // "1st" | "2nd" — only relevant for chapter mode
  const [mockTestHistory, setMockTestHistory] = useState([]); // real past attempts loaded from Firestore
  const [topicReviews, setTopicReviews] = useState([]); // explicit "reviewed this topic" events, resets the spacing clock
  // Which per-page data has been asked for. Loaded the first time a page that needs it opens
  // (see VIEW_DATA), then kept — so an app open costs ~31 Firestore reads instead of ~162.
  const [dataWanted, setDataWanted] = useState({ mockTests: false, topicReviews: false, studyPlan: false });
  const [recallCheck, setRecallCheck] = useState(null); // { subject, topic, status: "loading"|"active"|"results", questions, currentIndex, answers, score }
  const [topicsState, setTopicsState] = useState({ status: "setup", list: [] }); // "setup" | "loading" | "results"
  const [pyqStep, setPyqStep] = useState("browse"); // "puc" | "browse" | "chapters" | "years" | "sets" | "loading" | "results"
  const [pyqSelectionType, setPyqSelectionType] = useState(""); // "chapter" | "year"
  const [pyqSelection, setPyqSelection] = useState(""); // the chosen chapter name or year
  const [pyqSetNumber, setPyqSetNumber] = useState(""); // which NEET/JEE/KCET set code (50/60/70/80), for year-based browsing
  const [pyqBrowseMode, setPyqBrowseMode] = useState("questions"); // "questions" | "pdf" — which By Year sub-flow is active
  const [formulaPucYear, setFormulaPucYear] = useState("2nd");
  const [formulaChapter, setFormulaChapter] = useState("");
  const [rankMarksInput, setRankMarksInput] = useState("");
  const [rankPucInput, setRankPucInput] = useState(""); // 2nd PUC PCM %, only used for KCET

  const [studyExamDate, setStudyExamDate] = useState(() => localStorage.getItem("ibuddie_exam_date") || "");
  const [studyPlanStep, setStudyPlanStep] = useState("setup"); // "setup" | "analysis" | "loading" | "plan"
  const [studyPlan, setStudyPlan] = useState([]); // [{ day, date, focus }]
  const [studyPlanGeneratedAt, setStudyPlanGeneratedAt] = useState(null); // timestamp — used to figure out which plan "day" is today
  const [studyPlanCompletedTasks, setStudyPlanCompletedTasks] = useState({}); // { "day-taskIndex": true } — per-task completion
  const [selectedStudyDay, setSelectedStudyDay] = useState(null); // which day number is shown in the week-strip detail view
  const [pyqList, setPyqList] = useState([]);
  const [expandedPyqIndex, setExpandedPyqIndex] = useState(null); // which question card is expanded to show its solution
  const [pucYear, setPucYear] = useState("2nd"); // "1st" | "2nd"
  const [studySession, setStudySession] = useState({
    status: "setup", // "setup" | "active" | "complete"
    durationMinutes: 30,
    subjectId: "physics",
    topic: "",
    secondsLeft: 0,
  });
  const [vivaCallOpen, setVivaCallOpen] = useState(false);
  const [vivaSetup, setVivaSetup] = useState({ subjectId: "physics", topic: "", purpose: "neet" });
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const audioPlayerRef = useRef(null); // holds the currently-playing Sarvam AI audio, if any
  const ttsQueueRef = useRef(null); // { cancelled: bool } — lets us stop a chunked playback queue early
  const audioContextRef = useRef(null); // shared Web Audio context, created lazily on first Listen click
  const analyserRef = useRef(null); // AnalyserNode the avatar reads to animate its mouth to actual voice volume

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    function handleResize() {
      setIsMobile(window.innerWidth <= 768);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("ibuddie_theme", theme);
    } catch {}
  }, [theme]);

  // On (re)opening the app, file any leftover session from last time into Chat History,
  // then always start on a fresh chat instead of resuming where we left off.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("ibuddie_messages");
      if (saved) {
        const prevMessages = JSON.parse(saved);
        if (prevMessages.length > 0) {
          const firstUserMsg = prevMessages.find((m) => m.role === "user");
          const title = firstUserMsg ? firstUserMsg.content.slice(0, 60) : "Untitled chat";
          const archived = { id: Date.now(), title, messages: prevMessages, subject: prevMessages[0]?.subject || "general", ts: Date.now() };
          setConversations((prev) => [archived, ...prev].slice(0, 30));
          if (user?.uid) {
            setDoc(doc(db, "users", user.uid, "conversations", String(archived.id)), archived).catch((e) =>
              console.error("Failed to save leftover session to Firestore:", e)
            );
          }
        }
        localStorage.removeItem("ibuddie_messages");
      }
    } catch {
      // ignore malformed/missing storage
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load (or create) this user's per-model usage + subscriptions from Firestore.
  // Gemini/Haiku reset daily; Sonnet resets monthly — each model checks its own clock.
  useEffect(() => {
    if (!user?.uid) return;
    callCollege("me")
      .then((d) => setCollegeInvites(d.invites || 0))
      .catch(() => {}); // college features are optional — never block the student app on them
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    const todayStr = new Date().toDateString();
    const monthStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`; // local month, not UTC
    const defaultCounts = { gemini: 0, haiku: 0, sonnet: 0, ibuddie: 0 };
    const defaultSubs = { haiku: { active: false, expiresAt: 0 }, sonnet: { active: false, expiresAt: 0 } };

    async function loadUsage() {
      const ref = doc(db, "users", user.uid);
      const snap = await getDoc(ref);
      const defaultStreak = { current: 0, longest: 0, lastActiveDate: null };

      if (!snap.exists()) {
        await setDoc(ref, {
          counts: defaultCounts, lastResetDate: todayStr, lastResetMonth: monthStr, subscriptions: defaultSubs,
          streak: defaultStreak, xp: 0, badges: [], totalDoubtsAsked: 0, totalTestsCompleted: 0, hasPerfectScore: false,
        });
        setUsageCounts(defaultCounts);
        setSubscriptions(defaultSubs);
        setStreakData(defaultStreak);
        setXp(0);
        setBadges([]);
        return;
      }

      const data = snap.data();
      setSupportUnread(Boolean(data.supportUnread));
      let subs = { ...defaultSubs, ...(data.subscriptions || {}) };

      // Drop any subscription (haiku, sonnet — independent of each other) that's expired
      let subsChanged = false;
      for (const key of ["haiku", "sonnet"]) {
        if (subs[key]?.active && subs[key]?.expiresAt && Date.now() > subs[key].expiresAt) {
          subs[key] = { active: false, expiresAt: 0 };
          subsChanged = true;
        }
      }
      if (subsChanged) {
        await setDoc(ref, { subscriptions: subs }, { merge: true });
      }

      // Reset each model's counter on its own clock — daily models on a new day,
      // monthly models (Sonnet) on a new calendar month.
      const needsDayReset = data.lastResetDate !== todayStr;
      const needsMonthReset = data.lastResetMonth !== monthStr;
      let counts = { ...defaultCounts, ...(data.counts || {}) };
      const update = {};
      for (const key of MODEL_ORDER) {
        const isMonthly = MODELS[key].period === "month";
        if (isMonthly ? needsMonthReset : needsDayReset) counts[key] = 0;
      }
      if (needsDayReset || needsMonthReset) update.counts = counts;
      if (needsDayReset) update.lastResetDate = todayStr;
      if (needsMonthReset) update.lastResetMonth = monthStr;

      // Check for a broken streak on load — don't wait for the next activity to notice they
      // missed a day. today/yesterday keeps the streak alive; anything older breaks it.
      const todayLocal = localDateStr();
      const yesterdayLocal = localDateStr(new Date(Date.now() - 86400000));
      let streak = { ...defaultStreak, ...(data.streak || {}) };
      if (streak.lastActiveDate && streak.lastActiveDate !== todayLocal) {
        if (streak.lastActiveDate !== yesterdayLocal && streak.current !== 0) {
          streak = { ...streak, current: 0 };
          update.streak = streak;
        }
      }

      if (Object.keys(update).length > 0) {
        await setDoc(ref, update, { merge: true });
      }

      setUsageCounts(counts);
      setSubscriptions(subs);
      setStreakData(streak);
      setXp(data.xp || 0);
      setBadges(data.badges || []);
    }

    loadUsage().catch((e) => console.error("Failed to load usage:", e));
  }, [user?.uid]);

  // One-time recovery: if this browser has old, pre-migration conversation history sitting
  // in localStorage that was never carried over to Firestore, import it now so it isn't
  // lost — then load the (now-complete) conversation list from Firestore. Sequenced in one
  // effect so the load always happens after any recovery finishes, never racing it.
  useEffect(() => {
    if (!user?.uid) return;
    async function migrateThenLoadConversations() {
      const alreadyMigrated = localStorage.getItem("ibuddie_conversations_migrated");
      if (!alreadyMigrated) {
        try {
          const saved = localStorage.getItem("ibuddie_conversations");
          const oldConversations = saved ? JSON.parse(saved) : [];
          if (oldConversations.length > 0) {
            await Promise.all(
              oldConversations.map((c) =>
                setDoc(doc(db, "users", user.uid, "conversations", String(c.id)), c).catch((e) =>
                  console.error("Failed to migrate a conversation:", e)
                )
              )
            );
            console.log(`Recovered ${oldConversations.length} pre-migration conversation(s) into Firestore.`);
          }
          localStorage.setItem("ibuddie_conversations_migrated", "true");
        } catch (e) {
          console.error("Local history recovery failed:", e);
        }
      }

      try {
        const q = query(collection(db, "users", user.uid, "conversations"), orderBy("ts", "desc"), limit(30));
        const snap = await getDocs(q);
        setConversations(snap.docs.map((d) => d.data()));
      } catch (e) {
        console.error("Failed to load conversations from Firestore:", e);
      }
    }
    migrateThenLoadConversations();
  }, [user?.uid]);

  // Mark the data the current page needs; the loaders below run once per flag.
  useEffect(() => {
    const needs = VIEW_DATA[view];
    if (!needs) return;
    setDataWanted((w) => (needs.every((k) => w[k]) ? w : { ...w, ...Object.fromEntries(needs.map((k) => [k, true])) }));
  }, [view]);

  // Loads real past mock test attempts — used both to show the student their own history
  // and to feed wrong-answer topics into weak-topic detection for the Study Plan.
  useEffect(() => {
    if (!user?.uid || !dataWanted.mockTests) return;
    async function loadMockTestHistory() {
      try {
        const q = query(collection(db, "users", user.uid, "mockTestResults"), orderBy("ts", "desc"), limit(30));
        const snap = await getDocs(q);
        setMockTestHistory(snap.docs.map((d) => d.data()));
      } catch (e) {
        console.error("Failed to load mock test history from Firestore:", e);
      }
    }
    loadMockTestHistory();
  }, [user?.uid, dataWanted.mockTests]);

  // Loads explicit "reviewed this topic" events — these reset the spaced-repetition clock
  // for a topic when the student completes a quick recall check on it.
  useEffect(() => {
    if (!user?.uid || !dataWanted.topicReviews) return;
    async function loadTopicReviews() {
      try {
        const q = query(collection(db, "users", user.uid, "topicReviews"), orderBy("ts", "desc"), limit(100));
        const snap = await getDocs(q);
        setTopicReviews(snap.docs.map((d) => d.data()));
      } catch (e) {
        console.error("Failed to load topic reviews from Firestore:", e);
      }
    }
    loadTopicReviews();
  }, [user?.uid, dataWanted.topicReviews]);

  // Loads any previously-generated study plan so it survives navigation/refresh — no
  // need to re-spend a generation call just from leaving the tab and coming back.
  useEffect(() => {
    if (!user?.uid || !dataWanted.studyPlan) return;
    async function loadStudyPlan() {
      try {
        const snap = await getDoc(doc(db, "users", user.uid, "studyPlan", "current"));
        if (snap.exists()) {
          const data = snap.data();
          setStudyPlan(data.plan || []);
          setStudyPlanGeneratedAt(data.generatedAt || null);
          setStudyPlanCompletedTasks(data.completedTasks || {}); // old completedDays format from before this update is simply not carried over — a fresh regenerate resets tracking cleanly
          if (data.examDate) setStudyExamDate(data.examDate);
          if (data.plan && data.plan.length > 0) {
            setStudyPlanStep("plan");
            const daysSince = data.generatedAt ? Math.floor((Date.now() - data.generatedAt) / 86400000) + 1 : 1;
            const clamped = Math.min(Math.max(daysSince, 1), data.plan.length);
            setSelectedStudyDay(clamped);
          }
        }
      } catch (e) {
        console.error("Failed to load study plan from Firestore:", e);
      }
    }
    loadStudyPlan();
  }, [user?.uid, dataWanted.studyPlan]);


  useEffect(() => {
    try {
      localStorage.setItem("ibuddie_messages", JSON.stringify(messages));
    } catch {
      // storage full or unavailable — ignore
    }
  }, [messages]);

  function startNewChat() {
    if (messages.length > 0) {
      const firstUserMsg = messages.find((m) => m.role === "user");
      const title = firstUserMsg ? firstUserMsg.content.slice(0, 60) : "Untitled chat";
      const newConversation = { id: Date.now(), title, messages, subject, ts: Date.now() };
      setConversations((prev) => [newConversation, ...prev].slice(0, 30));
      if (user?.uid) {
        setDoc(doc(db, "users", user.uid, "conversations", String(newConversation.id)), newConversation).catch((e) =>
          console.error("Failed to save conversation to Firestore:", e)
        );
      }
    }
    setMessages([]);
    setAttachedImage(null);
    setInput("");
  }

  function openConversation(conv) {
    if (messages.length > 0) {
      const firstUserMsg = messages.find((m) => m.role === "user");
      const title = firstUserMsg ? firstUserMsg.content.slice(0, 60) : "Untitled chat";
      const current = { id: Date.now(), title, messages, subject, ts: Date.now() };
      setConversations((prev) => [current, ...prev.filter((c) => c.id !== conv.id)].slice(0, 30));
      if (user?.uid) {
        setDoc(doc(db, "users", user.uid, "conversations", String(current.id)), current).catch((e) =>
          console.error("Failed to save conversation to Firestore:", e)
        );
        deleteDoc(doc(db, "users", user.uid, "conversations", String(conv.id))).catch((e) =>
          console.error("Failed to remove reopened conversation from Firestore:", e)
        );
      }
    } else {
      setConversations((prev) => prev.filter((c) => c.id !== conv.id));
      if (user?.uid) {
        deleteDoc(doc(db, "users", user.uid, "conversations", String(conv.id))).catch((e) =>
          console.error("Failed to remove reopened conversation from Firestore:", e)
        );
      }
    }
    setMessages(conv.messages);
    setSubject(conv.subject || "general");
  }

  const currentSubject = SUBJECTS.find((s) => s.id === subject);

  function parseMessageSegments(text) {
    if (!text) return [];
    const segments = [];
    const fenceRegex = /```(\w*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;
    while ((match = fenceRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: "text", content: text.slice(lastIndex, match.index) });
      }
      segments.push({ type: "code", language: match[1] || "text", content: match[2].replace(/\n$/, "") });
      lastIndex = fenceRegex.lastIndex;
    }
    if (lastIndex < text.length) {
      segments.push({ type: "text", content: text.slice(lastIndex) });
    }
    return segments;
  }

  function copyToClipboard(text, index) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex((cur) => (cur === index ? null : cur)), 1800);
    }).catch((e) => console.error("Copy failed:", e));
  }

  function copyCodeBlock(text, key) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedCodeKey(key);
      setTimeout(() => setCopiedCodeKey((cur) => (cur === key ? null : cur)), 1800);
    }).catch((e) => console.error("Copy failed:", e));
  }

  // Ticks the mock test countdown once a second while active; auto-submits
  // (scoring whatever's answered so far) the moment it reaches zero.
  useEffect(() => {
    if (mockTest.status !== "active") return;
    if (mockTest.timeLeft <= 0) {
      finishMockTest();
      return;
    }
    const t = setTimeout(() => {
      setMockTest((prev) => (prev.status === "active" ? { ...prev, timeLeft: prev.timeLeft - 1 } : prev));
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mockTest.status, mockTest.timeLeft]);

  // Ticks the Study With Me countdown once a second while active, and awards XP
  // for focused time once it reaches zero. Deliberately not tied to `view` — it
  // keeps running in the background if the student switches to Doubt Desk to
  // ask the mentor something, so the timer really does "stay with them".
  useEffect(() => {
    if (studySession.status !== "active") return;
    if (studySession.secondsLeft <= 0) {
      finishStudySession();
      return;
    }
    const t = setTimeout(() => {
      setStudySession((prev) => (prev.status === "active" ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : prev));
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studySession.status, studySession.secondsLeft]);

  // Paywall check only — does NOT consume usage. Call this before the fetch;
  // call consumeUsage() separately, only after a request actually succeeds,
  // so a failed generation doesn't cost the student a free doubt.
  function canUseModel() {
    const modelConfig = MODELS[selectedModel];
    const hasActiveSub = modelConfig.upgradable && subscriptions[selectedModel]?.active;
    const outOfFreeChats = !hasActiveSub && usageCounts[selectedModel] >= modelConfig.freeLimit;
    if (outOfFreeChats) {
      setUpgradeModel(selectedModel);
      setUpgradeOpen(true);
      return false;
    }
    return true;
  }

  function consumeUsage() {
    const modelConfig = MODELS[selectedModel];
    const hasActiveSub = modelConfig.upgradable && subscriptions[selectedModel]?.active;
    if (!hasActiveSub && user?.uid) {
      setUsageCounts((prev) => ({ ...prev, [selectedModel]: prev[selectedModel] + 1 }));
      updateDoc(doc(db, "users", user.uid), { [`counts.${selectedModel}`]: increment(1) }).catch((e) =>
        console.error("Failed to update usage count:", e)
      );
    }
  }

  async function startMockTest() {
    if (subject === "general") return;
    if (!canUseModel()) return;

    setMockTest((prev) => ({ ...prev, status: "loading" }));
    try {
      const res = await fetch("/api/mock-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: currentSubject.label,
          exam,
          count: mockTest.count,
          model: selectedModel,
          chapter: mockTestMode === "chapter" ? mockTestChapter : undefined,
        }),
      });
      const rawBody = await res.text();
      let data;
      try {
        data = JSON.parse(rawBody);
      } catch {
        throw new Error("The server had trouble generating this test. Please try again in a moment.");
      }
      if (!res.ok || !data.questions) throw new Error(data.error || `Server error (${res.status})`);

      consumeUsage();
      setMockTest({
        status: "active",
        count: data.questions.length,
        questions: data.questions,
        currentIndex: 0,
        answers: {},
        timeLeft: data.questions.length * 45, // 45 seconds per question
        score: 0,
      });
    } catch (e) {
      console.error(e);
      alert(`Couldn't generate the mock test: ${e.message}`);
      setMockTest((prev) => ({ ...prev, status: "setup" }));
    }
  }

  function selectMockAnswer(qIndex, optionIndex) {
    setMockTest((prev) => ({ ...prev, answers: { ...prev.answers, [qIndex]: optionIndex } }));
  }

  function finishMockTest() {
    setMockTest((prev) => {
      let score = 0;
      const wrongTopics = [];
      prev.questions.forEach((q, i) => {
        if (prev.answers[i] === q.correctIndex) score++;
        else if (q.topic) wrongTopics.push(q.topic);
      });

      const result = { subject: currentSubject.label, exam, score, total: prev.questions.length, wrongTopics, chapter: mockTestMode === "chapter" ? mockTestChapter : null, ts: Date.now() };
      setMockTestHistory((h) => [result, ...h].slice(0, 30));

      if (user?.uid) {
        addDoc(collection(db, "users", user.uid, "mockTestResults"), result).catch((e) =>
          console.error("Failed to save mock test result:", e)
        );
        recordActivity("test", { score, total: prev.questions.length });
      }

      return { ...prev, status: "results", score };
    });
  }

  function resetMockTest() {
    setMockTest({ status: "setup", count: 5, questions: [], currentIndex: 0, answers: {}, timeLeft: 0, score: 0 });
  }

  function startStudySession() {
    setStudySession((prev) => ({ ...prev, status: "active", secondsLeft: prev.durationMinutes * 60 }));
  }

  function finishStudySession() {
    setStudySession((prev) => ({ ...prev, status: "complete" }));
    if (user?.uid) recordActivity("study", { minutes: studySession.durationMinutes });
  }

  function resetStudySession() {
    setStudySession({ status: "setup", durationMinutes: 30, subjectId: "physics", topic: "", secondsLeft: 0 });
  }

  function formatStudyTimer(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }

  async function startRecallCheck(subj, topic) {
    setRecallCheck({ subject: subj, topic, status: "loading", questions: [], currentIndex: 0, answers: {}, score: 0 });
    try {
      const subjectId = SUBJECTS.find((s) => s.label === subj)?.id;
      const res = await fetch("/api/mock-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: subj, exam, count: 3, model: selectedModel, chapter: topic }),
      });
      const data = await res.json();
      if (!res.ok || !data.questions) throw new Error(data.error || `Server error (${res.status})`);
      setRecallCheck({ subject: subj, topic, status: "active", questions: data.questions, currentIndex: 0, answers: {}, score: 0 });
    } catch (e) {
      console.error("Recall check failed:", e);
      setRecallCheck(null);
      alert("Couldn't build the recall check. Please try again.");
    }
  }

  function answerRecallQuestion(optionIndex) {
    setRecallCheck((prev) => ({ ...prev, answers: { ...prev.answers, [prev.currentIndex]: optionIndex } }));
  }

  function finishRecallCheck() {
    setRecallCheck((prev) => {
      let score = 0;
      prev.questions.forEach((q, i) => { if (prev.answers[i] === q.correctIndex) score++; });

      // Completing the check itself resets the spacing clock — re-engaging with the topic
      // is what matters for spaced repetition, regardless of the score this time.
      const review = { subject: prev.subject, topic: prev.topic, ts: Date.now() };
      setTopicReviews((r) => [review, ...r]);
      if (user?.uid) {
        addDoc(collection(db, "users", user.uid, "topicReviews"), review).catch((e) =>
          console.error("Failed to save topic review:", e)
        );
      }

      return { ...prev, status: "results", score };
    });
  }

  async function generateTopics() {
    if (subject === "general") return;
    if (!canUseModel()) return;

    setTopicsState({ status: "loading", list: [] });
    try {
      const res = await fetch("/api/important-topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: currentSubject.label, exam, puc: pucYear, model: selectedModel }),
      });
      const data = await res.json();
      if (!res.ok || !data.chapters) throw new Error(data.error || `Server error (${res.status})`);

      consumeUsage();
      setTopicsState({ status: "results", list: data.chapters });
    } catch (e) {
      console.error(e);
      alert(`Couldn't load important topics: ${e.message}`);
      setTopicsState({ status: "setup", list: [] });
    }
  }

  async function generatePyq(selectionType, selection) {
    if (subject === "general") return;

    setPyqSelectionType(selectionType);
    setPyqSelection(selection);
    setExpandedPyqIndex(null);

    // Year-based browsing = real stored papers only, never AI-generated.
    // NEET/JEE/KCET each release multiple sets per year, so ask which set next.
    if (selectionType === "year") {
      setPyqSetNumber("");
      setPyqStep("sets");
      return;
    }

    if (!canUseModel()) return;
    setPyqStep("loading");
    try {
      const res = await fetch("/api/pyq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: currentSubject.label,
          exam,
          puc: pucYear,
          model: selectedModel,
          chapter: selectionType === "chapter" ? selection : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.questions) throw new Error(data.error || `Server error (${res.status})`);

      consumeUsage();
      setPyqList(data.questions);
      setPyqStep("results");
    } catch (e) {
      console.error(e);
      alert(`Couldn't load practice questions: ${e.message}`);
      setPyqStep("browse");
    }
  }

  function selectPyqSet(setNumber) {
    setPyqSetNumber(setNumber);
    setExpandedPyqIndex(null);

    if (pyqBrowseMode === "pdf") {
      const pdfKey = `${exam}_${pyqSelection}_${setNumber}`;
      const pdfUrl = STORED_PDF_PAPERS[pdfKey];
      if (pdfUrl) {
        window.open(pdfUrl, "_blank", "noopener,noreferrer");
        setPyqStep("sets"); // stay on the set picker so they can open another one easily
        return;
      }
      setPyqStep("unavailable");
      return;
    }

    const key = `${exam}_${pyqSelection}_${currentSubject.label}_${setNumber}`;
    const stored = STORED_PYQ_PAPERS[key];
    if (stored && stored.length > 0) {
      setPyqList(stored);
      setPyqStep("results");
      return;
    }
    setPyqStep("unavailable");
  }

  // Aggregates real topic/subject data already tagged on every Doubt Desk answer — no
  // new tracking needed. More times a topic comes up = treated as a weaker area.
  function analyzeWeakTopics() {
    const allMessages = [...conversations.flatMap((c) => c.messages || []), ...messages];
    const countsBySubject = {}; // { Physics: { "Kinematics": 3, ... }, ... }
    for (const m of allMessages) {
      if (m.role !== "assistant" || !m.topic || !m.subject || m.subject === "general") continue;
      const subjLabel = SUBJECTS.find((s) => s.id === m.subject)?.label || m.subject;
      if (!countsBySubject[subjLabel]) countsBySubject[subjLabel] = {};
      countsBySubject[subjLabel][m.topic] = (countsBySubject[subjLabel][m.topic] || 0) + 1;
    }
    // Mock test wrong answers are a more direct signal of weakness than just asking about a
    // topic — weight each wrong answer as 2x a doubt, since it's confirmed you got it wrong
    // rather than just being curious about it.
    for (const result of mockTestHistory) {
      if (!result.subject || !result.wrongTopics) continue;
      if (!countsBySubject[result.subject]) countsBySubject[result.subject] = {};
      for (const topic of result.wrongTopics) {
        countsBySubject[result.subject][topic] = (countsBySubject[result.subject][topic] || 0) + 2;
      }
    }
    const result = {};
    for (const subj of Object.keys(countsBySubject)) {
      result[subj] = Object.entries(countsBySubject[subj])
        .map(([topic, count]) => ({ topic, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5); // top 5 weakest per subject is plenty to act on
    }
    return result;
  }

  // Spaced-repetition core: finds the most recent time each topic was touched, across real
  // doubt history, mock test wrong answers, and explicit "reviewed" events — then flags
  // topics that are due for a recall check before they're forgotten.
  function analyzeTopicRecency() {
    const topicLastSeen = {}; // "Subject|Topic" -> timestamp

    const allConvos = [...conversations, { messages, ts: Date.now() }];
    for (const conv of allConvos) {
      for (const m of conv.messages || []) {
        if (m.role !== "assistant" || !m.topic || !m.subject || m.subject === "general") continue;
        const subjLabel = SUBJECTS.find((s) => s.id === m.subject)?.label || m.subject;
        const key = `${subjLabel}|${m.topic}`;
        const ts = m.ts || conv.ts || Date.now();
        if (!topicLastSeen[key] || ts > topicLastSeen[key]) topicLastSeen[key] = ts;
      }
    }

    for (const result of mockTestHistory) {
      if (!result.subject || !result.wrongTopics) continue;
      for (const topic of result.wrongTopics) {
        const key = `${result.subject}|${topic}`;
        if (!topicLastSeen[key] || result.ts > topicLastSeen[key]) topicLastSeen[key] = result.ts;
      }
    }

    // Explicit reviews reset the clock — a topic just reviewed shouldn't show as "due" again immediately.
    for (const review of topicReviews) {
      const key = `${review.subject}|${review.topic}`;
      if (!topicLastSeen[key] || review.ts > topicLastSeen[key]) topicLastSeen[key] = review.ts;
    }

    const now = Date.now();
    return Object.entries(topicLastSeen)
      .map(([key, ts]) => {
        const [subj, topic] = key.split("|");
        return { subject: subj, topic, daysSince: Math.floor((now - ts) / 86400000), lastSeen: ts };
      })
      .filter((t) => t.daysSince >= 3) // spaced-repetition threshold — not due until at least 3 days out
      .sort((a, b) => b.daysSince - a.daysSince); // most overdue first
  }

  async function generateStudyPlan() {
    const weakTopics = analyzeWeakTopics();
    if (Object.keys(weakTopics).length === 0) return;
    if (!canUseModel()) return;

    setStudyPlanStep("loading");
    try {
      const today = new Date();
      const target = new Date(studyExamDate);
      const daysRemaining = Math.max(1, Math.ceil((target - today) / (1000 * 60 * 60 * 24)));

      const res = await fetch("/api/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weakTopics, exam, daysRemaining, model: selectedModel }),
      });
      const data = await res.json();
      if (!res.ok || !data.plan) throw new Error(data.error || `Server error (${res.status})`);

      consumeUsage();
      const generatedAt = Date.now();
      const normalizedPlan = data.plan.map((d, idx) => ({ ...d, day: idx + 1 })); // never trust the model's own day numbering — always derive from position
      setStudyPlan(normalizedPlan);
      setStudyPlanGeneratedAt(generatedAt);
      setStudyPlanCompletedTasks({});
      setSelectedStudyDay(1); // freshly generated plan starts at day 1 (today)
      setStudyPlanStep("plan");
      if (user?.uid) {
        setDoc(doc(db, "users", user.uid, "studyPlan", "current"), {
          plan: normalizedPlan,
          examDate: studyExamDate,
          generatedAt,
          completedTasks: {},
        }).catch((e) => console.error("Failed to save study plan to Firestore:", e));
      }
    } catch (e) {
      console.error(e);
      alert(`Couldn't build your study plan: ${e.message}`);
      setStudyPlanStep("analysis");
    }
  }

  function toggleStudyTaskComplete(dayNumber, taskIndex) {
    const key = `${dayNumber}-${taskIndex}`;
    setStudyPlanCompletedTasks((prev) => {
      const updated = { ...prev };
      if (updated[key]) delete updated[key];
      else updated[key] = true;
      if (user?.uid) {
        updateDoc(doc(db, "users", user.uid, "studyPlan", "current"), { completedTasks: updated }).catch((e) =>
          console.error("Failed to sync completed task:", e)
        );
      }
      return updated;
    });
  }

  // Core gamification engine — called whenever the student does something that counts
  // (asks a doubt, finishes a mock test). Updates streak, XP, and checks for new badges,
  // all against real activity, never simulated.
  async function recordActivity(type, meta = {}) {
    if (!user?.uid) return;

    const todayStr = localDateStr();
    const yesterday = localDateStr(new Date(Date.now() - 86400000));

    let newStreak = { ...streakData };
    if (streakData.lastActiveDate !== todayStr) {
      if (streakData.lastActiveDate === yesterday) {
        newStreak.current = streakData.current + 1;
      } else {
        newStreak.current = 1; // first activity ever, or streak had already broken
      }
      newStreak.lastActiveDate = todayStr;
      newStreak.longest = Math.max(newStreak.current, streakData.longest);
    }
    const streakExtendedToday = newStreak.lastActiveDate === todayStr && streakData.lastActiveDate !== todayStr;

    let xpGain = 0;
    if (type === "doubt") xpGain = 10;
    if (type === "test") xpGain = 25 + Math.round((meta.score / meta.total) * 25);
    if (type === "study") xpGain = Math.round((meta.minutes || 0) * (5 / 3)); // 30 focused minutes ≈ +50 XP
    if (streakExtendedToday) xpGain += 15;
    const newXp = xp + xpGain;

    const ref = doc(db, "users", user.uid);
    const update = { streak: newStreak, xp: newXp };
    if (type === "doubt") update.totalDoubtsAsked = increment(1);
    if (type === "test") {
      update.totalTestsCompleted = increment(1);
      if (meta.score === meta.total && meta.total > 0) update.hasPerfectScore = true;
    }
    if (type === "study") update.totalStudyMinutes = increment(meta.minutes || 0);

    // Badge checking needs the up-to-date lifetime totals, which increment() applies
    // server-side — so re-read after the update rather than trusting stale local counts.
    try {
      await setDoc(ref, update, { merge: true });
      const freshSnap = await getDoc(ref);
      const freshData = freshSnap.data();
      const statsForBadges = {
        streak: newStreak,
        totalDoubts: freshData.totalDoubtsAsked || 0,
        totalTests: freshData.totalTestsCompleted || 0,
        hasPerfectScore: !!freshData.hasPerfectScore,
        totalStudyMinutes: freshData.totalStudyMinutes || 0,
      };
      const currentBadges = freshData.badges || [];
      const earnedNow = BADGE_DEFS.filter((b) => !currentBadges.includes(b.id) && b.check(statsForBadges));
      if (earnedNow.length > 0) {
        const updatedBadges = [...currentBadges, ...earnedNow.map((b) => b.id)];
        await setDoc(ref, { badges: updatedBadges }, { merge: true });
        setBadges(updatedBadges);
        setNewBadgeToast(earnedNow[0]);
        setTimeout(() => setNewBadgeToast(null), 4000);
      }
      setStreakData(newStreak);
      setXp(newXp);
    } catch (e) {
      console.error("Failed to record activity:", e);
    }
  }

  // The limit prompt's Google button signs in without leaving the app, so the guest turns
  // into a real user under a mounted App — clear the guest gate the moment that happens.
  useEffect(() => {
    if (isGuest) return;
    setGuestLimitOpen(false);
    setGuestLimitError("");
    setGuestRemaining(GUEST_FREE_QUESTIONS);
  }, [isGuest]);

  // A reload starts the client's counter at its optimistic full value, so ask the server
  // what's actually left — a returning guest then sees the prompt straight away instead of
  // after one wasted question.
  useEffect(() => {
    if (!isGuest) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/guest-quota", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeaders()) },
          body: JSON.stringify({ action: "status" }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && typeof data.remaining === "number") {
          setGuestRemaining(Math.max(0, data.remaining));
        }
      } catch (e) {
        console.error("Couldn't check the guest allowance:", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isGuest]);

  async function handleGuestGoogleSignIn() {
    setGuestLimitError("");
    setGuestGoogleBusy(true);
    try {
      await signInWithGooglePopup();
      // onAuthStateChanged in main.jsx swaps `user` for the real account; the effect above
      // then closes this prompt. Their in-progress chat stays exactly where it is.
    } catch (e) {
      console.error("Google sign-in error:", e.code, e.message);
      setGuestLimitError(`Google sign-in failed: ${e.code || e.message}`);
    } finally {
      setGuestGoogleBusy(false);
    }
  }

  function formatTimer(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  // Shared by Doubt Desk and Tricks before any /api/ask call. Guests get GUEST_FREE_QUESTIONS
  // answered questions, then the sign-in prompt — this is the fast path only; api/ask.js
  // enforces the same limit against the anonymous ID token, so nothing here can be skipped
  // by editing the page. Signed-in users are held to their model's free allowance.
  function checkAskAllowance() {
    if (isGuest && guestRemaining <= 0) {
      setGuestLimitError("");
      setGuestLimitOpen(true);
      return { allowed: false };
    }

    const modelConfig = MODELS[selectedModel];
    const hasActiveSub = modelConfig.upgradable && subscriptions[selectedModel]?.active;
    const outOfFreeChats = !hasActiveSub && usageCounts[selectedModel] >= modelConfig.freeLimit;
    const periodLabel = modelConfig.period === "month" ? "this month" : "today";

    if (outOfFreeChats) {
      if (modelConfig.upgradable) {
        setUpgradeModel(selectedModel);
        setUpgradeOpen(true);
      } else {
        alert(`You've used all ${modelConfig.freeLimit} free ${modelConfig.label} doubts for ${periodLabel}. Try again later, or switch models.`);
      }
      return { allowed: false };
    }
    return { allowed: true, hasActiveSub };
  }

  // Streams one /api/ask answer for the Tricks page into onText(fullText).
  // Returns "ok", "blocked" (limit or upgrade prompt shown) or "error".
  async function askAi(question, systemPrompt, onText) {
    if (!checkAskAllowance().allowed) return "blocked";
    consumeUsage();
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ question, systemPrompt, model: selectedModel }),
      });
      if (response.status === 403) {
        const data = await response.json().catch(() => ({}));
        if (data.error === GUEST_LIMIT_CODE) {
          setGuestRemaining(0);
          setGuestLimitError("");
          setGuestLimitOpen(true);
          return "blocked";
        }
      }
      if (!response.ok || !response.body) throw new Error("Stream failed");

      const remaining = response.headers.get(GUEST_REMAINING_HEADER);
      if (remaining !== null) setGuestRemaining(Math.max(0, Number(remaining) || 0));

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fullText += decoder.decode(value, { stream: true });
        onText(fullText);
      }
      recordActivity("doubt");
      return "ok";
    } catch (e) {
      console.error("Trick finder failed:", e);
      return "error";
    }
  }

  // "⚡ Shortcut" on a Doubt Desk answer: open Tricks with that question ready to go.
  function showShortcut(assistantIndex) {
    const originalQuestion = messages[assistantIndex - 1]?.content;
    if (!originalQuestion) return;
    setTrickSeed({ text: originalQuestion, n: Date.now() });
    setView("tricks");
  }

  async function sendMessage(overrideQuestion, displayText) {
    const question = (overrideQuestion ?? input).trim();
    if ((!question && !attachedImage) || loading) return;

    const { allowed, hasActiveSub } = checkAskAllowance();
    if (!allowed) return;

    setInput("");
    const imageForSend = attachedImage;
    setAttachedImage(null);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: displayText || question || "(sent an image)", ...(imageForSend?.previewUrl ? { imagePreview: imageForSend.previewUrl } : {}), subject, exam, model: selectedModel, ts: Date.now() },
    ]);
    setLoading(true);

    if (!hasActiveSub && user?.uid) {
      setUsageCounts((prev) => ({ ...prev, [selectedModel]: prev[selectedModel] + 1 }));
      updateDoc(doc(db, "users", user.uid), { [`counts.${selectedModel}`]: increment(1) }).catch((e) =>
        console.error("Failed to update usage count:", e)
      );
    }

    const isGeneral = subject === "general";
    const conciseInstruction = "Keep the explanation focused and concise — 150-250 words unless the question genuinely needs a longer worked example or derivation.";
    const codeInstruction = "If the answer includes code, wrap ONLY the code in a fenced block using triple backticks with the language name right after the opening backticks, e.g. ```python\\ncode here\\n```. Never use any other markdown symbols like ** or # anywhere.";
    const toneInstruction = "Speak like a warm, encouraging friend and guide — patient and human, never robotic or overly formal. It's fine to sound like a supportive senior/tutor, not a textbook.";
    const languageInstruction = "iBuddie supports English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, and Bengali — including students who mix languages or type in Roman script the way they actually text, e.g. \"Current electricity easy agi explain madi\" (Romanized Kannada + English) or \"Bhai electrochemistry samjha do\" (Hindi + English). Detect whichever language(s) and script the student used — native script or Romanized — and reply naturally in that same style: mix in English scientific/technical terms the way students in that region actually speak (Hinglish, Kanglish, Tanglish, and so on), rather than translating everything into pure formal Kannada/Hindi/etc. or switching entirely into English. If the student wrote in plain English, reply in English. If the language is genuinely ambiguous, default to English. The TOPIC: and DIFFICULTY: header lines below must always stay in exactly this English format regardless of the reply language, since the app parses them — only the explanation after them should switch language.";
    const systemPrompt = isGeneral
      ? `You are iBuddie's AI Mentor in General mode — a clear, well-researched assistant anyone can use for any question, not limited to exam prep.
Answer accurately and helpfully, structured with short paragraphs or numbered steps where useful. ${codeInstruction} ${conciseInstruction} ${toneInstruction} ${languageInstruction}
Format your response EXACTLY as:
TOPIC: <short topic name for what this question is about>
DIFFICULTY: <Basic, Intermediate, or Advanced>
<then a blank line, then your full answer.>`
      : `You are iBuddie's AI Mentor, an expert ${currentSubject.label} tutor for Indian Class 11-12 students preparing for ${exam}.
Answer the student's doubt clearly and step by step, matched to the ${exam} syllabus and difficulty level. ${codeInstruction} ${conciseInstruction} ${toneInstruction} ${languageInstruction}
Format your response EXACTLY as:
TOPIC: <short topic name, e.g. "Optics — Refraction at Curved Surfaces">
DIFFICULTY: <Easy, Medium, or Hard for ${exam}>
<then a blank line, then your full explanation in plain text with clear steps. Use short paragraphs or numbered steps.>`;

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({
          question: question || "Please look at this image and help explain it.",
          systemPrompt,
          image: imageForSend ? { mediaType: imageForSend.mediaType, data: imageForSend.data } : undefined,
          model: selectedModel,
        }),
      });

      // Out of guest questions: show the sign-in prompt rather than an error bubble, and
      // hand the student back what they'd just typed instead of stranding it in the thread.
      if (response.status === 403) {
        const data = await response.json().catch(() => ({}));
        if (data.error === GUEST_LIMIT_CODE) {
          setGuestRemaining(0);
          setGuestLimitError("");
          setGuestLimitOpen(true);
          setMessages((prev) => prev.slice(0, -1));
          if (overrideQuestion == null) setInput(question);
          setAttachedImage(imageForSend);
          return;
        }
      }

      if (!response.ok || !response.body) throw new Error("Stream failed");

      // Sent only for guests, and only once the AI has actually answered — the server
      // doesn't count a question until then, so a failed request never carries this header.
      const remaining = response.headers.get(GUEST_REMAINING_HEADER);
      if (remaining !== null) setGuestRemaining(Math.max(0, Number(remaining) || 0));

      setMessages((prev) => [...prev, { role: "assistant", topic: "", difficulty: "", body: "", subject }]);
      setLoading(false);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fullText += decoder.decode(value, { stream: true });
        const parsed = parseReply(fullText);
        setMessages((prev) => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "assistant", ...parsed, subject, ts: Date.now() };
          return updated;
        });
      }
      recordActivity("doubt");
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", topic: "", difficulty: "", body: "Couldn't reach the AI Mentor. Please try again.", subject }]);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  // The backend is stateless (each question is independent, no memory of prior turns), so
  // this builds a self-contained prompt including both the original question and what was
  // already explained, so the AI can genuinely try a different angle instead of repeating itself.
  function explainDifferently(assistantIndex) {
    const originalQuestion = messages[assistantIndex - 1]?.content;
    const previousAnswer = messages[assistantIndex]?.body;
    if (!originalQuestion || !previousAnswer || loading) return;
    const prompt = `I asked: "${originalQuestion}"\n\nYou explained: "${previousAnswer.slice(0, 600)}"\n\nI still don't fully understand — can you explain this again in a different way? Try a simpler analogy or break it into smaller steps, don't just repeat the same explanation.`;
    sendMessage(prompt, "Can you explain that differently? I'm still confused.");
  }

  function handleFileSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const base64 = dataUrl.split(",")[1];
      setAttachedImage({ mediaType: file.type, data: base64, previewUrl: dataUrl });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  useEffect(() => {
    try {
      localStorage.setItem("ibuddie_wake_word", wakeWordEnabled ? "true" : "false");
    } catch {}
  }, [wakeWordEnabled]);

  // Background "Hey Darling" listener — only runs while enabled, and pauses whenever the
  // regular mic or the voice call itself is already using the microphone, to avoid conflicts.
  useEffect(() => {
    const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!wakeWordEnabled || !SpeechRecognitionCtor || recording || voiceCallOpen) {
      wakeRecognitionRef.current?.stop();
      return;
    }

    let stopped = false;

    function startWakeListener() {
      if (stopped) return;
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = voiceLang;
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript.toLowerCase();
          if (transcript.includes("hey darling") || transcript.includes("hey, darling")) {
            const isProUser = MODEL_ORDER.some((key) => subscriptions[key]?.active);
            if (isProUser) setVoiceCallOpen(true);
            else {
              setUpgradeModel(selectedModel);
              setUpgradeOpen(true);
            }
            return;
          }
        }
      };
      recognition.onerror = (event) => {
        if (stopped) return;
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setWakeWordEnabled(false); // mic permission denied — turn the feature back off cleanly
        }
        // other errors (e.g. "no-speech", which is expected often during ambient listening) — onend handles restart
      };
      recognition.onend = () => {
        if (!stopped) {
          try {
            recognition.start();
          } catch {}
        }
      };

      wakeRecognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {}
    }

    startWakeListener();

    return () => {
      stopped = true;
      try {
        wakeRecognitionRef.current?.stop();
      } catch {}
    };
  }, [wakeWordEnabled, recording, voiceCallOpen, voiceLang, subscriptions, selectedModel]);

  function toggleVoiceInput() {
    const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      alert("Voice input isn't supported in this browser. Try Chrome.");
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      setRecording(false);
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      setInput((prev) => (prev ? prev + " " + transcript : transcript));
    };
    recognition.onerror = () => setRecording(false);
    recognition.onend = () => setRecording(false);
    recognitionRef.current = recognition;
    recognition.start();
    setRecording(true);
  }

  function speakWithBrowserVoice(text, index) {
    setLoadingIndex(null); // browser voice starts near-instantly, no loading phase to show
    if (!window.speechSynthesis) {
      alert("Voice output isn't supported in this browser. Try Chrome.");
      setSpeakingIndex(null);
      return;
    }
    const isKannada = /[\u0C80-\u0CFF]/.test(text);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = isKannada ? "kn-IN" : "en-IN";
    utterance.rate = 0.95;
    utterance.onend = () => setSpeakingIndex(null);
    utterance.onerror = () => setSpeakingIndex(null);
    window.speechSynthesis.speak(utterance);
  }

  // Splits a reply into small sentence-based chunks (Kannada danda "।" included) so we
  // can fetch several short Sarvam TTS clips in parallel instead of one long blocking one.
  function splitIntoSpeechChunks(text, maxChunkLen = 220, maxChunks = 6) {
    const sentences = text.split(/(?<=[.!?।])\s+/).filter(Boolean);
    const chunks = [];
    let current = "";
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length > maxChunkLen && current) {
        chunks.push(current.trim());
        current = sentence;
      } else {
        current = candidate;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    if (chunks.length === 0) return [text];
    // Cap the number of parallel requests — merge any overflow into the final chunk
    let result = chunks;
    if (chunks.length > maxChunks) {
      const head = chunks.slice(0, maxChunks - 1);
      const tail = chunks.slice(maxChunks - 1).join(" ");
      result = [...head, tail];
    }
    return shortenOpeningChunk(result, 70);
  }

  // Splits an oversized first chunk at the nearest word boundary so the very first
  // burst of audio is tiny (~70 chars) — this is what actually drops time-to-first-sound,
  // since synthesis + transfer time scales with how much text is in that first request.
  function shortenOpeningChunk(chunks, openingMaxLen) {
    if (chunks.length === 0 || chunks[0].length <= openingMaxLen) return chunks;
    const first = chunks[0];
    let cutIndex = first.lastIndexOf(" ", openingMaxLen);
    if (cutIndex <= 0) cutIndex = openingMaxLen; // no space found — hard cut as a fallback
    const opening = first.slice(0, cutIndex).trim();
    const rest = first.slice(cutIndex).trim();
    const result = [...chunks];
    result.splice(0, 1, opening, rest);
    return result;
  }

  async function fetchSpeechChunk(chunkText, languageCode) {
    const res = await fetch("/api/text-to-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: chunkText, languageCode }),
    });
    if (!res.ok) throw new Error("Sarvam TTS chunk request failed");
    return res.blob();
  }

  function ensureAnalyser() {
    if (!audioContextRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioContextRef.current = new AudioCtx();
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 256;
      analyserRef.current.connect(audioContextRef.current.destination);
    }
    if (audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume().catch(() => {});
    }
  }

  async function playSarvamChunks(text, isKannada) {
    const languageCode = isKannada ? "kn-IN" : "en-IN";
    const chunks = splitIntoSpeechChunks(text);
    const queueState = { cancelled: false };
    ttsQueueRef.current = queueState;
    ensureAnalyser(); // set up (or resume) the audio graph the avatar's mouth animation reads from

    // Kick off every chunk's request at once — the first (short) chunk comes back fast,
    // and later chunks are already generating in the background by the time we reach them.
    const chunkPromises = chunks.map((chunk) => fetchSpeechChunk(chunk, languageCode));

    for (let i = 0; i < chunkPromises.length; i++) {
      if (queueState.cancelled) return;
      const blob = await chunkPromises[i];
      if (queueState.cancelled) return;
      const url = URL.createObjectURL(blob);
      await new Promise((resolve, reject) => {
        const player = new Audio(url);
        audioPlayerRef.current = player;
        try {
          const source = audioContextRef.current.createMediaElementSource(player);
          source.connect(analyserRef.current);
        } catch (e) {
          console.error("Could not connect audio analyser (avatar mouth won't be reactive for this clip):", e);
        }
        player.onended = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        player.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Playback error"));
        };
        player
          .play()
          .then(() => setLoadingIndex(null)) // first sound is actually playing now — swap loading spinner for the "Stop" state
          .catch(reject);
      });
    }
  }

  async function speakMessage(text, index) {
    // Toggle off if this exact message is already speaking (whether still loading or already playing)
    if (speakingIndex === index) {
      window.speechSynthesis?.cancel();
      audioPlayerRef.current?.pause();
      if (ttsQueueRef.current) ttsQueueRef.current.cancelled = true;
      setSpeakingIndex(null);
      setLoadingIndex(null);
      return;
    }
    // Stop whatever else was reading (browser voice or a Sarvam clip)
    window.speechSynthesis?.cancel();
    audioPlayerRef.current?.pause();
    if (ttsQueueRef.current) ttsQueueRef.current.cancelled = true;

    const isKannada = /[\u0C80-\u0CFF]/.test(text);
    const isProUser = MODEL_ORDER.some((key) => subscriptions[key]?.active);
    setSpeakingIndex(index);

    // Pro users get the natural Sarvam AI voice; free users (and any Sarvam failure) fall back to the free browser voice
    if (isProUser) {
      setLoadingIndex(index); // show a spinner while the first chunk generates
      try {
        await playSarvamChunks(text, isKannada);
        setSpeakingIndex(null);
        setLoadingIndex(null);
        return;
      } catch (e) {
        console.error("Sarvam TTS failed, falling back to browser voice:", e);
        // fall through to browser voice below (which clears loadingIndex itself)
      }
    }

    speakWithBrowserVoice(text, index);
  }

  function loadRazorpayScript() {
    return new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }

  async function handleUpgrade() {
    const tier = upgradeModel; // "haiku" | "sonnet"
    if (!tier) return;
    // A guest has no account for a subscription to attach to — send them to sign in first.
    if (isGuest) {
      setUpgradeOpen(false);
      setGuestLimitError("");
      setGuestLimitOpen(true);
      return;
    }
    const modelConfig = MODELS[tier];
    setUpgradeBusy(true);
    try {
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        alert("Couldn't load payment gateway. Check your connection and try again.");
        setUpgradeBusy(false);
        return;
      }

      const subRes = await fetch("/api/create-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier, uid: user.uid }),
      });
      const subOrder = await subRes.json();
      if (!subRes.ok) throw new Error(subOrder.error || "Could not create subscription");

      const options = {
        key: import.meta.env.VITE_RAZORPAY_KEY_ID,
        subscription_id: subOrder.subscriptionId,
        name: `iBuddie ${modelConfig.label} Pro`,
        description: `Auto-renewing ${modelConfig.label} access — ${modelConfig.priceDisplay}`,
        handler: async function (response) {
          try {
            const verifyRes = await fetch("/api/verify-subscription", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_subscription_id: response.razorpay_subscription_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const result = await verifyRes.json();
            if (verifyRes.ok && result.success) {
              // Optimistic ~30-day window for instant UI feedback — the webhook
              // corrects this to the real billing-cycle date moments later, and
              // is the source of truth for every renewal after this first one.
              const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
              const newSubs = {
                ...subscriptions,
                [tier]: { active: true, expiresAt, subscriptionId: response.razorpay_subscription_id, status: "activated" },
              };
              await updateDoc(doc(db, "users", user.uid), { [`subscriptions.${tier}`]: newSubs[tier] });
              setSubscriptions(newSubs);
              setUpgradeOpen(false);
              alert(`You're now on ${modelConfig.label} Pro! It'll auto-renew at ${modelConfig.priceDisplay} until you cancel.`);
            } else {
              alert("Payment verification failed. If money was deducted, contact support.");
            }
          } catch (e) {
            console.error(e);
            alert("Something went wrong verifying your payment. Contact support if you were charged.");
          } finally {
            setUpgradeBusy(false);
          }
        },
        modal: {
          ondismiss: () => setUpgradeBusy(false),
        },
        prefill: { name: user?.name || "" },
        theme: { color: ACCENT },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (e) {
      console.error(e);
      alert("Couldn't start checkout. Please try again.");
      setUpgradeBusy(false);
    }
  }

  async function handleCancelSubscription(tier) {
    const subscriptionId = subscriptions[tier]?.subscriptionId;
    if (!subscriptionId) return;
    if (!window.confirm(`Stop auto-renewal for ${MODELS[tier].label} Pro? You'll keep access until the current billing period ends.`)) return;

    setCancelBusy(tier);
    try {
      const res = await fetch("/api/cancel-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const result = await res.json();
      if (res.ok && result.success) {
        alert(`Auto-renewal turned off for ${MODELS[tier].label} Pro. You'll keep access until it expires, then drop to the free tier.`);
      } else {
        alert("Couldn't cancel right now. Please try again.");
      }
    } catch (e) {
      console.error(e);
      alert("Couldn't cancel right now. Please try again.");
    } finally {
      setCancelBusy(null);
    }
  }

  return (
    <div data-ibuddie-theme={theme} style={{ height: "100vh", width: "100%", display: "flex", background: "var(--ibuddie-sidebar-bg)", backgroundImage: "linear-gradient(var(--ibuddie-sidebar-border) 1px, transparent 1px), linear-gradient(90deg, var(--ibuddie-sidebar-border) 1px, transparent 1px)", backgroundSize: "32px 32px", fontFamily: "'Inter', system-ui, sans-serif", overflow: "hidden" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
        ::placeholder { color: #8C7D6B; }
        textarea:focus { outline: none; }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        [data-ibuddie-theme] {
          --ibuddie-sidebar-bg: #F2EFE7;
          --ibuddie-sidebar-border: #DAD4C5;
          --ibuddie-sidebar-text: #17140F;
          --ibuddie-sidebar-muted: #8C7D6B;
          --ibuddie-sidebar-gold-text: #8F6A08;
          --ibuddie-sidebar-chip-bg: rgba(23,20,15,0.06);
        }
        [data-ibuddie-theme="dark"] {
          --ibuddie-sidebar-bg: #201C15;
          --ibuddie-sidebar-border: #3A342A;
          --ibuddie-sidebar-text: #F2EFE7;
          --ibuddie-sidebar-muted: #B0A28C;
          --ibuddie-sidebar-gold-text: #E0B24D;
          --ibuddie-sidebar-chip-bg: rgba(255,255,255,0.08);
        }
        @media (max-width: 768px) {
          .ibuddie-main { padding: 12px !important; }
          .ibuddie-subjects { flex-wrap: nowrap !important; overflow-x: auto !important; -webkit-overflow-scrolling: touch; }
          .ibuddie-subjects > div { flex-shrink: 0; }
          .ibuddie-chat-card { padding: 14px !important; }
          .ibuddie-input-icons { gap: 10px !important; }
          .ibuddie-empty-headline { font-size: 13px !important; }
          .ibuddie-user-bubble { font-size: 13px !important; padding: 10px 14px !important; }
          .ibuddie-ai-bubble { font-size: 13px !important; padding: 12px 14px !important; line-height: 1.6 !important; }
          .ibuddie-tag { font-size: 9px !important; padding: 2px 7px !important; }
          .ibuddie-input-textarea { font-size: 13px !important; }
        }
      `}</style>

      {/* Mobile sidebar backdrop */}
      {isMobile && sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 30 }}
        />
      )}

      {/* Sidebar */}
      <div
        style={{
          width: sidebarOpen ? 236 : 72, background: "var(--ibuddie-sidebar-bg)", display: "flex", flexDirection: "column",
          padding: sidebarOpen ? "22px 16px" : "22px 10px", flexShrink: 0, transition: "width 0.18s ease",
          position: isMobile ? "fixed" : "relative", top: 0, left: 0, height: isMobile ? "100vh" : "auto",
          zIndex: isMobile ? 35 : 1, transform: isMobile && !sidebarOpen ? "translateX(-100%)" : "translateX(0)",
          overflowY: "auto",
        }}
      >
        <div
          onClick={() => setSidebarOpen((v) => !v)}
          style={{
            position: "absolute", top: 24, right: -12, width: 24, height: 24, borderRadius: "50%",
            background: ACCENT, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
            cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.25)", zIndex: 2,
          }}
        >
          {sidebarOpen ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 6px", marginBottom: 18, justifyContent: sidebarOpen ? "flex-start" : "center", flexWrap: "wrap" }}>
          {sidebarOpen ? (
            <>
              <span style={{ fontSize: 22, fontWeight: 800, color: "var(--ibuddie-sidebar-text)" }}>i<span style={{ color: "#B8860B" }}>Buddie</span></span>
              {MODEL_ORDER.filter((k) => subscriptions[k]?.active).map((k) => (
                <div
                  key={k}
                  onClick={() => setSettingsOpen(true)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "#B8860B14", border: "1px solid #B8860B33", borderRadius: 999, padding: "2px 8px", cursor: "pointer" }}
                >
                  <Crown size={10} color="#B8860B" />
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--ibuddie-sidebar-gold-text)" }}>{MODELS[k].label}</span>
                </div>
              ))}
            </>
          ) : (
            <span style={{ fontSize: 20, fontWeight: 800, color: "var(--ibuddie-sidebar-text)" }}>i</span>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {NAV_ITEMS.map((item) => (
            <div
              key={item.key}
              title={item.label}
              onClick={() => {
                if (item.key === "doubt") startNewChat();
                if (item.key === "pyq") { setPyqStep("browse"); setPyqSetNumber(""); setPyqBrowseMode("questions"); }
                setView(item.key);
                if (isMobile) setSidebarOpen(false);
              }}
              style={{
                display: "flex", alignItems: "center", gap: 11,
                padding: sidebarOpen ? "7px 12px" : "7px 0",
                justifyContent: sidebarOpen ? "flex-start" : "center",
                borderRadius: 10,
                background: view === item.key ? ACCENT : "transparent",
                color: view === item.key ? "#FFFFFF" : "var(--ibuddie-sidebar-muted)",
                fontSize: 13.5, fontWeight: 500, cursor: "pointer",
              }}
            >
              <item.icon size={17} />
              {sidebarOpen && (
                <>
                  <span style={{ flex: 1 }}>{item.label}</span>
                  {item.key === "college" && collegeInvites > 0 && (
                    <span title="You have a class invite" style={{ width: 8, height: 8, borderRadius: "50%", background: "#D9720D", flexShrink: 0 }} />
                  )}
                  {item.key === "doubt" && (
                    <Plus size={15} color={view === item.key ? "#FFFFFF" : "var(--ibuddie-sidebar-muted)"} style={{ flexShrink: 0 }} />
                  )}
                </>
              )}
            </div>
          ))}
        </div>

        {/* Chat History */}
        {sidebarOpen && (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--ibuddie-sidebar-border)", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ fontWeight: 700, fontSize: 12.5, color: "var(--ibuddie-sidebar-muted)", marginBottom: 8, letterSpacing: "0.03em", textTransform: "uppercase" }}>Chat History</div>
            {conversations.length > 0 && (
              <div style={{ position: "relative", marginBottom: 8 }}>
                <Search size={13} color="var(--ibuddie-sidebar-muted)" style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)" }} />
                <input
                  type="text"
                  value={historySearchQuery}
                  onChange={(e) => setHistorySearchQuery(e.target.value)}
                  placeholder="Search your past doubts…"
                  style={{ width: "100%", padding: "7px 10px 7px 28px", borderRadius: 8, border: "1px solid var(--ibuddie-sidebar-border)", fontSize: 11.5, color: "var(--ibuddie-sidebar-text)", boxSizing: "border-box", background: "var(--ibuddie-sidebar-bg)" }}
                />
              </div>
            )}
            {conversations.length === 0 && <div style={{ fontSize: 11.5, color: "var(--ibuddie-sidebar-muted)" }}>Past chats will show up here once you start a new one.</div>}
            {(() => {
              const q = historySearchQuery.trim().toLowerCase();
              const results = q === "" ? conversations.map((conv) => ({ conv, snippet: null })) : conversations
                .map((conv) => {
                  if (conv.title.toLowerCase().includes(q)) return { conv, snippet: null };
                  const hit = (conv.messages || []).find((m) =>
                    (m.content && m.content.toLowerCase().includes(q)) ||
                    (m.body && m.body.toLowerCase().includes(q)) ||
                    (m.topic && m.topic.toLowerCase().includes(q))
                  );
                  if (!hit) return null;
                  const text = hit.body || hit.content || hit.topic || "";
                  const idx = text.toLowerCase().indexOf(q);
                  const start = Math.max(0, idx - 25);
                  const snippet = (start > 0 ? "…" : "") + text.slice(start, idx + q.length + 40) + "…";
                  return { conv, snippet };
                })
                .filter(Boolean);

              if (q !== "" && results.length === 0) {
                return <div style={{ fontSize: 11.5, color: "var(--ibuddie-sidebar-muted)", padding: "6px 4px" }}>No past doubts match "{historySearchQuery}"</div>;
              }

              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minHeight: 200, overflowY: "auto" }}>
                  {results.map(({ conv, snippet }) => {
                    const s = SUBJECTS.find((sub) => sub.id === conv.subject);
                    return (
                      <div
                        key={conv.id}
                        onClick={() => { openConversation(conv); setView("doubt"); setHistorySearchQuery(""); if (isMobile) setSidebarOpen(false); }}
                        style={{ display: "flex", gap: 9, padding: "6px 4px", borderRadius: 8, cursor: "pointer" }}
                      >
                        <div style={{ width: 26, height: 26, borderRadius: 7, background: "var(--ibuddie-sidebar-chip-bg)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          {s ? <s.icon size={12} color="var(--ibuddie-sidebar-text)" /> : <MessageSquare size={12} color="var(--ibuddie-sidebar-text)" />}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 500, color: "var(--ibuddie-sidebar-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{conv.title}</div>
                          {snippet ? (
                            <div style={{ fontSize: 10, color: "var(--ibuddie-sidebar-gold-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{snippet}</div>
                          ) : (
                            <div style={{ fontSize: 10, color: "var(--ibuddie-sidebar-muted)" }}>{s?.label || "General"} · {timeAgo(conv.ts)}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {!sidebarOpen && <div style={{ flex: 1 }} />}
      </div>

      {/* Main */}
      <div className="ibuddie-main" style={{ flex: 1, display: "flex", padding: isMobile ? "14px 10px 22px" : "8px 10px 22px", gap: 20, minWidth: 0, height: "100vh", overflow: "hidden" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
          {/* Top bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: isMobile ? 8 : 3 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {isMobile && (
                <Menu size={12} color="#2B2018" style={{ cursor: "pointer" }} onClick={() => setSidebarOpen(true)} />
              )}
              <span style={{ fontSize: isMobile ? 7 : 12, fontWeight: 600, color: "#8C7D6B", letterSpacing: "0.04em" }}>
                AI MENTOR · {view === "doubt" ? "DOUBT DESK" : view === "studywithme" ? "STUDY WITH ME" : view === "voiceviva" ? "VOICE VIVA" : view === "ailecture" ? "AI LECTURE" : view === "mocktest" ? "DAILY MOCK TEST" : view === "pyq" ? "PYQ BANK" : view === "studyplan" ? "STUDY PLAN" : view === "formulas" ? "FORMULA BANK" : view === "tricks" ? "TRICKS & SHORTCUTS" : view === "rankpredictor" ? "RANK PREDICTOR" : view === "revision" ? "REVISION REMINDERS" : view === "college" ? "MY COLLEGE" : "IMPORTANT TOPICS"}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 8 : 14, position: "relative" }}>
              {user?.uid && (
                <div
                  onClick={() => setAchievementsOpen(true)}
                  style={{ display: "flex", alignItems: "center", gap: isMobile ? 4 : 6, background: "#FFFFFF", padding: isMobile ? "3px 7px" : "5px 12px", borderRadius: 999, boxShadow: "0 1px 4px rgba(20,15,5,0.25)", cursor: "pointer" }}
                >
                  <Flame size={isMobile ? 11 : 15} color={streakData.current > 0 ? "#D9720D" : "#8C7D6B"} fill={streakData.current > 0 ? "#D9720D" : "none"} />
                  <span style={{ fontSize: isMobile ? 8 : 12.5, fontWeight: 700, color: "#2B2018" }}>{streakData.current}</span>
                  <span style={{ fontSize: isMobile ? 7 : 11, color: "#8C7D6B", borderLeft: "1px solid #E4E2DA", paddingLeft: isMobile ? 4 : 8, marginLeft: 1 }}>{xp} XP</span>
                </div>
              )}
              <NoticeBell notices={notices} isMobile={isMobile} unreadReplies={supportUnread ? 1 : 0} onOpenReports={() => setReportOpen("mine")} />
              <div
                onClick={() => setProfileOpen((v) => !v)}
                style={{ display: "flex", alignItems: "center", gap: isMobile ? 5 : 8, background: "#FFFFFF", padding: isMobile ? "3px 6px 3px 3px" : "5px 10px 5px 5px", borderRadius: 999, boxShadow: "0 1px 4px rgba(20,15,5,0.25)", cursor: "pointer" }}
              >
                <div style={{ width: isMobile ? 16 : 26, height: isMobile ? 16 : 26, borderRadius: "50%", background: ACCENT, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: isMobile ? 7 : 12, fontWeight: 700, flexShrink: 0 }}>
                  {(user?.name || "A")[0].toUpperCase()}
                </div>
                <span style={{ fontSize: isMobile ? 8 : 13, fontWeight: 600, color: "#2B2018", whiteSpace: "nowrap" }}>Hi, {user?.name || "there"}</span>
                <ChevronDown size={isMobile ? 8 : 14} color="#8C7D6B" />
              </div>
              {profileOpen && (
                <div style={{ position: "absolute", top: 44, right: 0, background: "#FFFFFF", borderRadius: 12, boxShadow: "0 8px 24px rgba(20,15,5,0.18)", padding: 6, minWidth: 160, zIndex: 10 }}>
                  <div style={{ padding: "8px 12px", fontSize: 12, color: "#8C7D6B", borderBottom: "1px solid #E4E2DA", marginBottom: 4 }}>
                    {user?.name || "Account"}
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setSettingsOpen(true); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: "#2B2018", borderRadius: 8, cursor: "pointer" }}
                  >
                    Settings
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setReportOpen("new"); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: "#2B2018", borderRadius: 8, cursor: "pointer" }}
                  >
                    Report a problem
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setReportOpen("mine"); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: "#2B2018", borderRadius: 8, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
                  >
                    My reports{supportUnread && <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#D9420D" }} />}
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); onLogout && onLogout(); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: "#B23B3B", borderRadius: 8, cursor: "pointer" }}
                  >
                    Logout
                  </div>
                </div>
              )}
            </div>
          </div>

          <NoticeBanner notices={notices} isMobile={isMobile} />
          {reportOpen && (
            <ReportProblem
              startOn={reportOpen}
              page={view}
              onClose={() => setReportOpen(null)}
              onSeen={() => {
                if (!supportUnread) return;
                setSupportUnread(false);
                if (user?.uid) updateDoc(doc(db, "users", user.uid), { supportUnread: false }).catch(() => {});
              }}
            />
          )}

          {/* Subject cards + exam pills */}
          <div style={{ display: view === "college" ? "none" : "flex", justifyContent: "space-between", alignItems: "center", marginBottom: isMobile ? 8 : 2, flexWrap: "wrap", gap: 12 }}>
            <div className="ibuddie-subjects" style={{ display: "flex", gap: isMobile ? 5 : 5 }}>
              {SUBJECTS.map((s) => (
                <div
                  key={s.id}
                  onClick={() => { setSubject(s.id); setPyqStep("browse"); setPyqSetNumber(""); setPyqBrowseMode("questions"); setMockTestChapter(""); }}
                  style={{
                    width: isMobile ? 50 : 56, padding: isMobile ? "6px 5px" : "6px 5px", borderRadius: isMobile ? 9 : 10, textAlign: "center", cursor: "pointer",
                    background: subject === s.id ? `${s.color}14` : "#FFFFFF",
                    border: subject === s.id ? `1.5px solid ${s.color}` : "1.5px solid #E4E2DA",
                  }}
                >
                  <s.icon size={isMobile ? 12 : 14} color={s.color} style={{ marginBottom: isMobile ? 3 : 4 }} />
                  <div style={{ fontSize: isMobile ? 7 : 8.5, fontWeight: 600, color: subject === s.id ? s.color : "#8C7D6B" }}>{s.label}</div>
                </div>
              ))}
            </div>
            {subject !== "general" && (
              <div style={{ display: "flex", gap: 4, background: "#FFFFFF", border: "1px solid #E4E2DA", borderRadius: 10, padding: 3 }}>
                {EXAMS.map((ex) => (
                  <div
                    key={ex}
                    onClick={() => setExam(ex)}
                    style={{
                      padding: "7px 16px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                      background: exam === ex ? "#FFFFFF" : "transparent",
                      color: exam === ex ? ACCENT : "#8C7D6B",
                      border: exam === ex ? `1px solid ${ACCENT}` : "1px solid transparent",
                    }}
                  >
                    {ex}
                  </div>
                ))}
              </div>
            )}
          </div>

          {view === "college" && <CollegeHub isMobile={isMobile} isGuest={isGuest} onSignIn={onExitGuest} onInvitesChange={setCollegeInvites} />}

          {/* Chat card */}
          {view === "doubt" && (
          <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 24, display: "flex", flexDirection: "column", minHeight: 0 }}>
            {messages.length === 0 && (
              <DoubtDeskBanner userName={user?.name} streak={streakData.current} xp={xp} exam={exam} />
            )}
            {messages.length > 0 && (
              <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 20, minHeight: 0 }}>
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <div key={i} style={{ alignSelf: "flex-end", maxWidth: "82%" }}>
                      <div className="ibuddie-user-bubble" style={{ background: ACCENT, color: "#fff", padding: "14px 18px", borderRadius: "16px 16px 4px 16px", fontSize: 15, lineHeight: 1.6, textAlign: "left" }}>
                        {m.imagePreview && (
                          <img src={m.imagePreview} alt="attached" style={{ width: "100%", maxWidth: 220, borderRadius: 10, marginBottom: 8, display: "block" }} />
                        )}
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <div key={i} style={{ alignSelf: "flex-start", maxWidth: "92%" }}>
                      {m.topic && (
                        <div style={{ display: "flex", gap: 6, marginBottom: 7, flexWrap: "wrap" }}>
                          <span className="ibuddie-tag" style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: `${SUBJECTS.find((s) => s.id === m.subject)?.color || ACCENT}14`, color: SUBJECTS.find((s) => s.id === m.subject)?.color || ACCENT }}>
                            {m.topic}
                          </span>
                          {m.difficulty && (
                            <span className="ibuddie-tag" style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: "#F2F2F0", color: "#1A1A1A" }}>
                              {m.difficulty}
                            </span>
                          )}
                        </div>
                      )}
                      {parseMessageSegments(m.body).map((seg, si) =>
                        seg.type === "code" ? (
                          <div key={si} style={{ background: "#1E1E1E", borderRadius: 12, overflow: "hidden", marginBottom: 4 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", background: "#2A2A2A" }}>
                              <span style={{ fontSize: 12, color: "#B5B0A8", fontFamily: "monospace" }}>{seg.language}</span>
                              <div
                                onClick={() => copyCodeBlock(seg.content, `${i}-${si}`)}
                                style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer", color: "#B5B0A8", fontSize: 11.5 }}
                              >
                                {copiedCodeKey === `${i}-${si}` ? (
                                  <>
                                    <Check size={13} />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={13} />
                                    <span>Copy code</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <pre style={{ margin: 0, padding: "14px 16px", overflowX: "auto", fontSize: 13.5, lineHeight: 1.6, color: "#E8E6E1", fontFamily: "'SF Mono', Consolas, monospace", textAlign: "left" }}>
                              <code>{seg.content}</code>
                            </pre>
                          </div>
                        ) : (
                          seg.content.trim() && (
                            <div key={si} className="ibuddie-ai-bubble" style={{ background: "#F2F2F0", padding: "16px 18px", borderRadius: "4px 16px 16px 16px", fontSize: 15, lineHeight: 1.75, color: "#2B2018", whiteSpace: "pre-wrap", marginBottom: 4, textAlign: "left" }}>
                              {seg.content.trim()}
                            </div>
                          )
                        )
                      )}
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <div
                          onClick={() => copyToClipboard(m.body, i)}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 6, padding: "4px 6px", borderRadius: 6, cursor: "pointer", color: "#8C7D6B", fontSize: 11.5 }}
                        >
                          {copiedIndex === i ? (
                            <>
                              <Check size={13} />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy size={13} />
                              <span>Copy</span>
                            </>
                          )}
                        </div>
                        <div
                          onClick={() => speakMessage(m.body, i)}
                          title={loadingIndex === i ? "Generating voice…" : speakingIndex === i ? "Stop" : "Listen to this reply"}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 6, padding: "4px 6px", borderRadius: 6, cursor: "pointer", color: speakingIndex === i ? "#2F6B4A" : "#8C7D6B", fontSize: 11.5 }}
                        >
                          {loadingIndex === i ? (
                            <>
                              <Loader2 size={13} style={{ animation: "spin 0.8s linear infinite" }} />
                              <span>Loading…</span>
                            </>
                          ) : speakingIndex === i ? (
                            <>
                              <VolumeX size={13} style={{ animation: "pulse 1.2s ease-in-out infinite" }} />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 size={13} />
                              <span>Listen</span>
                            </>
                          )}
                        </div>
                        {m.body && (
                          <div
                            onClick={() => explainDifferently(i)}
                            title="Get a different explanation"
                            style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 6, padding: "4px 6px", borderRadius: 6, cursor: loading ? "default" : "pointer", color: loading ? "#C9C3B8" : "#8C7D6B", fontSize: 11.5 }}
                          >
                            <HelpCircle size={13} />
                            <span>Still confused?</span>
                          </div>
                        )}
                        {m.body && messages[i - 1]?.content && (
                          <div
                            onClick={() => showShortcut(i)}
                            title="Find a faster trick for this question"
                            style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 6, padding: "4px 6px", borderRadius: 6, cursor: "pointer", color: "#8C7D6B", fontSize: 11.5 }}
                          >
                            <Zap size={13} />
                            <span>Shortcut</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
                {loading && <div style={{ alignSelf: "flex-start", fontSize: 12.5, color: "#8C7D6B" }}>thinking…</div>}
              </div>
            )}

            {messages.length === 0 && (
              <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", textAlign: "center", color: "#8C7D6B", marginBottom: 22, minHeight: 0 }}>
                <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
                  <div
                    style={{
                      width: 104,
                      height: 104,
                      borderRadius: "50%",
                      background: INK,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      boxShadow: "0 10px 28px rgba(23,20,15,0.16)",
                      animation: "avatarBob 3.2s ease-in-out infinite",
                    }}
                  >
                    <ReactiveFace size={56} isSpeaking={false} />
                  </div>
                </div>
                <div className="ibuddie-empty-headline" style={{ fontSize: 14.5 }}>
                  {subject === "general" ? "Ask me anything to get started." : `Ask any ${currentSubject.label.toLowerCase()} doubt to get started.`}
                </div>
                <AvatarKeyframes />
              </div>
            )}

            {/* Input row */}
            <div style={{ marginTop: messages.length === 0 ? 0 : 16, border: "1px solid #E4E2DA", borderRadius: 16, padding: "10px 12px", background: "#FFFFFF" }}>
              {attachedImage && (
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#F2F2F0", borderRadius: 10, padding: "6px 8px", marginBottom: 8 }}>
                  <img src={attachedImage.previewUrl} alt="attached" style={{ width: 40, height: 40, borderRadius: 6, objectFit: "cover" }} />
                  <span style={{ fontSize: 12, color: "#8C7D6B" }}>Image attached</span>
                  <span onClick={() => setAttachedImage(null)} style={{ cursor: "pointer", fontSize: 13, color: "#B23B3B", padding: "0 6px" }}>✕</span>
                </div>
              )}
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={subject === "general" ? "Type any question…" : `Type your ${currentSubject.label.toLowerCase()} doubt here…`}
                rows={3}
                spellCheck={false}
                className="ibuddie-input-textarea"
                style={{ width: "100%", border: "none", outline: "none", resize: "none", fontFamily: "'Inter', sans-serif", fontSize: 14, color: "#2B2018", background: "#FFFFFF" }}
              />
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelected} style={{ display: "none" }} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                <div className="ibuddie-input-icons" style={{ display: "flex", alignItems: "center", gap: 14, color: "#8C7D6B" }}>
                  <Paperclip size={17} style={{ cursor: "pointer" }} onClick={() => fileInputRef.current?.click()} />
                  <Camera size={17} style={{ cursor: "pointer" }} onClick={() => fileInputRef.current?.click()} />

                  {/* Model picker — dropdown inline in the ask box */}
                  <div style={{ position: "relative" }}>
                    <div
                      onClick={() => setModelMenuOpen((v) => !v)}
                      style={{
                        display: "flex", alignItems: "center", gap: 4, cursor: "pointer",
                        padding: "5px 10px", borderRadius: 999, border: "1px solid #E4E2DA",
                        background: "#F9F9F7",
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "#2B2018" }}>{MODELS[selectedModel].label}</span>
                      <ChevronDown size={13} color="#8C7D6B" style={{ transform: modelMenuOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
                    </div>

                    {modelMenuOpen && (
                      <>
                        <div onClick={() => setModelMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 39 }} />
                        <div
                          style={{
                            position: "absolute", bottom: "calc(100% + 8px)", left: 0, zIndex: 40,
                            background: "#FFFFFF", border: "1px solid #E4E2DA", borderRadius: 12,
                            boxShadow: "0 8px 24px rgba(20,15,10,0.12)", padding: 6, width: 200,
                          }}
                        >
                          {SELECTABLE_MODELS.map((key) => {
                            const m = MODELS[key];
                            const isActive = selectedModel === key;
                            const hasSub = m.upgradable && subscriptions[key]?.active;
                            const isUnlimited = hasSub || m.freeLimit === Infinity;
                            const remaining = isUnlimited ? null : Math.max(0, m.freeLimit - usageCounts[key]);
                            const periodLabel = m.period === "month" ? "left this month" : "left today";
                            return (
                              <div
                                key={key}
                                onClick={() => { setSelectedModel(key); setModelMenuOpen(false); }}
                                style={{
                                  display: "flex", flexDirection: "column", gap: 1,
                                  padding: "8px 10px", borderRadius: 8, cursor: "pointer",
                                  background: isActive ? "#F2F2F0" : "transparent",
                                }}
                              >
                                <span style={{ fontSize: 13, fontWeight: 700, color: "#2B2018" }}>{m.label}</span>
                                <span style={{ fontSize: 10.5, color: "#8C7D6B" }}>
                                  {isUnlimited ? "Unlimited" : `${remaining}/${m.freeLimit} ${periodLabel}`}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div
                    onClick={() => setVoiceLang((prev) => (prev === "en-IN" ? "kn-IN" : "en-IN"))}
                    title="Voice input language"
                    style={{
                      fontSize: 10.5, fontWeight: 700, color: "#8C7D6B", cursor: "pointer",
                      border: "1px solid #E4E2DA", borderRadius: 999, padding: "3px 8px", userSelect: "none",
                    }}
                  >
                    {voiceLang === "en-IN" ? "EN" : "ಕನ್ನಡ"}
                  </div>
                  <Mic
                    size={18}
                    color={recording ? "#B23B3B" : "#8C7D6B"}
                    style={{ cursor: "pointer", animation: recording ? "pulse 1s infinite" : "none" }}
                    onClick={toggleVoiceInput}
                    title={`Voice input (${voiceLang === "en-IN" ? "English" : "Kannada"})`}
                  />
                  <Phone
                    size={18}
                    color="#8C7D6B"
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      const isProUser = MODEL_ORDER.some((key) => subscriptions[key]?.active);
                      if (isProUser) setVoiceCallOpen(true);
                      else {
                        setUpgradeModel(selectedModel);
                        setUpgradeOpen(true);
                      }
                    }}
                    title="Talk live with iBuddie"
                  />
                  <button
                    onClick={() => sendMessage()}
                    disabled={loading || (!input.trim() && !attachedImage)}
                    style={{
                      display: "flex", alignItems: "center", gap: 6,
                      padding: "9px 20px", borderRadius: 12, border: "none",
                      background: loading || (!input.trim() && !attachedImage) ? "#E4E2DA" : ACCENT,
                      color: loading || (!input.trim() && !attachedImage) ? "#8C7D6B" : "#fff",
                      fontWeight: 600, fontSize: 13.5, cursor: loading || (!input.trim() && !attachedImage) ? "default" : "pointer",
                    }}
                  >
                    <Send size={14} /> Ask
                  </button>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Study With Me card */}
          {view === "studywithme" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {studySession.status === "setup" ? (() => {
                const daysSinceGenerated = studyPlanGeneratedAt ? Math.floor((Date.now() - studyPlanGeneratedAt) / 86400000) + 1 : 1;
                const todaysPlanDay = studyPlan.find((d) => d.day === daysSinceGenerated) || studyPlan[0];
                const suggestedTopic = todaysPlanDay?.tasks?.find((t, ti) => !studyPlanCompletedTasks[`${todaysPlanDay.day}-${ti}`]) || todaysPlanDay?.tasks?.[0] || "";

                return (
                  <div style={{ margin: "auto", textAlign: "center", maxWidth: 380, width: "100%" }}>
                    <Timer size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                    <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>Study With Me</div>
                    <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>Pick a focus session length — iBuddie stays with you the whole time.</div>

                    {todaysPlanDay && suggestedTopic && (
                      <button
                        onClick={() => {
                          const subj = SUBJECTS.find((s) => s.label === todaysPlanDay.subject);
                          setStudySession((prev) => ({ ...prev, subjectId: subj ? subj.id : prev.subjectId, topic: suggestedTopic }));
                        }}
                        style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 14, background: "#B8860B0D", border: `1px solid ${ACCENT}33`, marginBottom: 20, cursor: "pointer" }}
                      >
                        <Target size={20} color="#B8860B" style={{ flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 11, color: "#8C7D6B", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3 }}>Today's mission</div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: "#2B2018" }}>{todaysPlanDay.subject} — {suggestedTopic}</div>
                        </div>
                        <span style={{ fontSize: 11.5, color: ACCENT, fontWeight: 700, flexShrink: 0 }}>Use this</span>
                      </button>
                    )}

                    <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                      {SUBJECTS.filter((s) => s.id !== "general").map((s) => (
                        <button
                          key={s.id}
                          onClick={() => setStudySession((prev) => ({ ...prev, subjectId: s.id }))}
                          style={{
                            display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10,
                            border: studySession.subjectId === s.id ? `1.5px solid ${ACCENT}` : "1px solid #E4E2DA",
                            background: studySession.subjectId === s.id ? "#17140F0D" : "#FFFFFF",
                            color: "#2B2018", fontWeight: 600, fontSize: 12.5, cursor: "pointer",
                          }}
                        >
                          <s.icon size={14} /> {s.label}
                        </button>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={studySession.topic}
                      onChange={(e) => setStudySession((prev) => ({ ...prev, topic: e.target.value }))}
                      placeholder="What are you studying? (e.g. Current Electricity)"
                      style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1.5px solid #E4E2DA", fontSize: 13.5, color: "#2B2018", marginBottom: 20, boxSizing: "border-box" }}
                    />

                    <div style={{ fontSize: 11.5, color: "#8C7D6B", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 8 }}>Duration</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 24, flexWrap: "wrap" }}>
                      {[15, 30, 45, 60].map((mins) => (
                        <button
                          key={mins}
                          onClick={() => setStudySession((prev) => ({ ...prev, durationMinutes: mins }))}
                          style={{
                            padding: "10px 18px", borderRadius: 10,
                            border: studySession.durationMinutes === mins ? "none" : "1px solid #E4E2DA",
                            background: studySession.durationMinutes === mins ? ACCENT : "#FFFFFF",
                            color: studySession.durationMinutes === mins ? "#fff" : "#2B2018",
                            fontWeight: 700, fontSize: 13.5, cursor: "pointer",
                          }}
                        >
                          {mins} min
                        </button>
                      ))}
                    </div>

                    <button
                      onClick={startStudySession}
                      style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                    >
                      <Timer size={16} /> Let's study together
                    </button>
                  </div>
                );
              })() : studySession.status === "active" ? (() => {
                const totalSeconds = studySession.durationMinutes * 60;
                const elapsedPercent = totalSeconds > 0 ? Math.round(((totalSeconds - studySession.secondsLeft) / totalSeconds) * 100) : 0;
                const subjectMeta = SUBJECTS.find((s) => s.id === studySession.subjectId) || SUBJECTS[1];
                const filledBars = Math.round(elapsedPercent / 10);

                return (
                  <div style={{ margin: "auto", textAlign: "center", maxWidth: 380, width: "100%" }}>
                    <div style={{ fontSize: 13.5, color: "#8C7D6B", marginBottom: 4 }}>📚 Let's study together.</div>
                    <div style={{ fontSize: 40, fontWeight: 800, color: "#2B2018", letterSpacing: 1, fontVariantNumeric: "tabular-nums", marginBottom: 22 }}>
                      {formatStudyTimer(studySession.secondsLeft)}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", borderRadius: 14, background: "#B8860B0D", border: `1px solid ${ACCENT}33`, marginBottom: 20, textAlign: "left" }}>
                      <subjectMeta.icon size={22} color="#B8860B" style={{ flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: "#8C7D6B", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3 }}>Today's mission</div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#2B2018" }}>{subjectMeta.label}{studySession.topic ? ` — ${studySession.topic}` : ""}</div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 3, marginBottom: 8 }}>
                      {Array.from({ length: 10 }).map((_, i) => (
                        <div key={i} style={{ flex: 1, height: 8, borderRadius: 4, background: i < filledBars ? GREEN : "#E4E2DA" }} />
                      ))}
                    </div>
                    <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 26 }}>{elapsedPercent}% through this session</div>

                    <button
                      onClick={() => {
                        setInput(studySession.topic ? `I need help with ${studySession.topic}` : "I need help with what I'm studying right now.");
                        if (subjectMeta.id !== "general") setSubject(subjectMeta.id);
                        setView("doubt");
                      }}
                      style={{ width: "100%", padding: "12px 0", borderRadius: 12, border: `1px solid ${ACCENT}`, background: "#FFFFFF", color: ACCENT, fontWeight: 700, fontSize: 13.5, cursor: "pointer", marginBottom: 10 }}
                    >
                      Need help? Ask Mentor
                    </button>
                    <button
                      onClick={resetStudySession}
                      style={{ width: "100%", padding: "10px 0", borderRadius: 12, border: "none", background: "transparent", color: "#8C7D6B", fontWeight: 600, fontSize: 12.5, cursor: "pointer", textDecoration: "underline" }}
                    >
                      End session early
                    </button>
                  </div>
                );
              })() : (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 340 }}>
                  <div style={{ fontSize: 34, marginBottom: 10 }}>🎉</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 18 }}>Session complete</div>
                  <div style={{ display: "flex", justifyContent: "center", gap: 24, marginBottom: 26 }}>
                    <div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: GREEN }}>+{Math.round(studySession.durationMinutes * (5 / 3))} XP</div>
                      <div style={{ fontSize: 11, color: "#8C7D6B" }}>earned</div>
                    </div>
                    <div style={{ width: 1, background: "#E4E2DA" }} />
                    <div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: "#2B2018" }}>{studySession.durationMinutes} min</div>
                      <div style={{ fontSize: 11, color: "#8C7D6B" }}>focused</div>
                    </div>
                  </div>
                  <button
                    onClick={resetStudySession}
                    style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: "pointer" }}
                  >
                    Start another session
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Voice Viva card */}
          {view === "voiceviva" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              <div style={{ margin: "auto", textAlign: "center", maxWidth: 380, width: "100%" }}>
                <Mic size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>Voice Viva Mode</div>
                <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>
                  iBuddie asks questions out loud, listens to your spoken answer, and immediately follows up — a real oral exam, hands-free.
                </div>

                <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                  {SUBJECTS.filter((s) => s.id !== "general").map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setVivaSetup((prev) => ({ ...prev, subjectId: s.id }))}
                      style={{
                        display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10,
                        border: vivaSetup.subjectId === s.id ? `1.5px solid ${ACCENT}` : "1px solid #E4E2DA",
                        background: vivaSetup.subjectId === s.id ? "#17140F0D" : "#FFFFFF",
                        color: "#2B2018", fontWeight: 600, fontSize: 12.5, cursor: "pointer",
                      }}
                    >
                      <s.icon size={14} /> {s.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={vivaSetup.topic}
                  onChange={(e) => setVivaSetup((prev) => ({ ...prev, topic: e.target.value }))}
                  placeholder="Narrow it down? (e.g. Current Electricity) — optional"
                  style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: "1.5px solid #E4E2DA", fontSize: 13.5, color: "#2B2018", marginBottom: 20, boxSizing: "border-box" }}
                />

                <div style={{ fontSize: 11.5, color: "#8C7D6B", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 8 }}>What's this for?</div>
                <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 24, flexWrap: "wrap" }}>
                  {VIVA_PURPOSES.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setVivaSetup((prev) => ({ ...prev, purpose: p.id }))}
                      style={{
                        padding: "8px 14px", borderRadius: 10,
                        border: vivaSetup.purpose === p.id ? "none" : "1px solid #E4E2DA",
                        background: vivaSetup.purpose === p.id ? ACCENT : "#FFFFFF",
                        color: vivaSetup.purpose === p.id ? "#fff" : "#2B2018",
                        fontWeight: 700, fontSize: 12.5, cursor: "pointer",
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => {
                    const isProUser = MODEL_ORDER.some((key) => subscriptions[key]?.active);
                    if (isProUser) setVivaCallOpen(true);
                    else {
                      setUpgradeModel(selectedModel);
                      setUpgradeOpen(true);
                    }
                  }}
                  style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  <Mic size={16} /> 🎙️ Viva Me
                </button>
                <div style={{ fontSize: 11, color: "#8C7D6B", marginTop: 12 }}>Requires an active iBuddie subscription — this uses live voice, same as Voice Call.</div>
              </div>
            </div>
          )}

          {/* Mock Test card */}
          {view === "ailecture" && (
            <AiLecture subject={currentSubject} isGeneral={subject === "general"} exam={exam} />
          )}

          {view === "mocktest" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {subject === "general" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 320 }}>
                  <Calendar size={28} color="#B8860B" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 14.5 }}>Pick a subject (Physics, Chemistry, Biology, or Mathematics) from above to start a mock test.</div>
                </div>
              ) : mockTest.status === "setup" ? (() => {
                const totalTests = mockTestHistory.length;
                const avgScore = totalTests > 0 ? Math.round(mockTestHistory.reduce((sum, r) => sum + (r.score / r.total) * 100, 0) / totalTests) : 0;
                const bestResult = totalTests > 0 ? mockTestHistory.reduce((best, r) => ((r.score / r.total) > (best.score / best.total) ? r : best)) : null;
                const bestPct = bestResult ? Math.round((bestResult.score / bestResult.total) * 100) : 0;
                const subjectCounts = {};
                for (const r of mockTestHistory) subjectCounts[r.subject] = (subjectCounts[r.subject] || 0) + 1;
                const last7DaysTests = mockTestHistory.filter((r) => Date.now() - r.ts < 7 * 24 * 60 * 60 * 1000);
                const RING_R = 30, RING_C = 2 * Math.PI * 30;

                return (
                  <div style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}>
                    {totalTests > 0 && (
                      <div style={{ background: "linear-gradient(135deg, #B8860B, #8F6A08)", borderRadius: 16, padding: 20, marginBottom: 22, display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
                        <div style={{ position: "relative", width: 76, height: 76, flexShrink: 0 }}>
                          <svg width={76} height={76} style={{ transform: "rotate(-90deg)" }}>
                            <circle cx={38} cy={38} r={RING_R} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth={7} />
                            <circle cx={38} cy={38} r={RING_R} fill="none" stroke="#fff" strokeWidth={7} strokeLinecap="round" strokeDasharray={RING_C} strokeDashoffset={RING_C - (avgScore / 100) * RING_C} />
                          </svg>
                          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 800, color: "#fff" }}>{avgScore}%</div>
                        </div>
                        <div style={{ flex: 1, minWidth: 160 }}>
                          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.8)", fontWeight: 600, marginBottom: 2 }}>Your Test Progress</div>
                          <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginBottom: 4 }}>{totalTests} Tests Taken</div>
                          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)" }}>Average {avgScore}% · Best {bestPct}% ({bestResult.subject})</div>
                        </div>
                      </div>
                    )}

                    <div style={{ textAlign: "center", marginBottom: 26 }}>
                      <Calendar size={26} color="#B8860B" style={{ marginBottom: 10 }} />
                      <div style={{ fontSize: 17, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{currentSubject.label} Mock Test</div>
                      <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>{exam} level · timed · auto-scored</div>
                    </div>

                    {/* Mode selector */}
                    <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
                      <div
                        onClick={() => { setMockTestMode("full"); setMockTestChapter(""); }}
                        style={{ flex: 1, padding: "14px 12px", borderRadius: 12, cursor: "pointer", textAlign: "center", border: mockTestMode === "full" ? `1.5px solid ${ACCENT}` : "1px solid #E4E2DA", background: mockTestMode === "full" ? "#B8860B0D" : "#FFFFFF" }}
                      >
                        <PlayCircle size={18} color="#8F6A08" style={{ marginBottom: 4 }} />
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#2B2018" }}>Full Syllabus</div>
                        <div style={{ fontSize: 10.5, color: "#8C7D6B" }}>Mixed topics</div>
                      </div>
                      <div
                        onClick={() => setMockTestMode("chapter")}
                        style={{ flex: 1, padding: "14px 12px", borderRadius: 12, cursor: "pointer", textAlign: "center", border: mockTestMode === "chapter" ? `1.5px solid ${ACCENT}` : "1px solid #E4E2DA", background: mockTestMode === "chapter" ? "#B8860B0D" : "#FFFFFF" }}
                      >
                        <BookMarked size={18} color="#8F6A08" style={{ marginBottom: 4 }} />
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#2B2018" }}>Chapter Test</div>
                        <div style={{ fontSize: 10.5, color: "#8C7D6B" }}>One chapter only</div>
                      </div>
                    </div>

                    {mockTestMode === "chapter" && (
                      <div style={{ marginBottom: 20 }}>
                        <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 12 }}>
                          {[{ id: "1st", label: "1st PUC" }, { id: "2nd", label: "2nd PUC" }].map((p) => (
                            <div
                              key={p.id}
                              onClick={() => { setMockTestPucYear(p.id); setMockTestChapter(""); }}
                              style={{ padding: "6px 16px", borderRadius: 999, cursor: "pointer", fontSize: 12.5, fontWeight: 700, border: mockTestPucYear === p.id ? "1.5px solid #B8860B" : "1px solid #E4E2DA", background: mockTestPucYear === p.id ? "#B8860B14" : "#FFFFFF", color: mockTestPucYear === p.id ? "#8F6A08" : "#2B2018" }}
                            >
                              {p.label}
                            </div>
                          ))}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                          {(PUC_SYLLABUS[currentSubject.label]?.[mockTestPucYear] || []).map((chapter) => (
                            <div
                              key={chapter}
                              onClick={() => setMockTestChapter(chapter)}
                              style={{ padding: "10px 14px", borderRadius: 9, cursor: "pointer", fontSize: 12.5, border: mockTestChapter === chapter ? "1.5px solid #B8860B" : "1px solid #E4E2DA", background: mockTestChapter === chapter ? "#B8860B14" : "#F9F9F7", color: "#2B2018" }}
                            >
                              {chapter}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div style={{ textAlign: "center", marginBottom: mockTestHistory.length > 0 ? 32 : 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: "#8C7D6B", marginBottom: 10 }}>Number of questions</div>
                      <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 26 }}>
                        {[5, 10, 15].map((n) => (
                          <div
                            key={n}
                            onClick={() => setMockTest((prev) => ({ ...prev, count: n }))}
                            style={{
                              padding: "9px 18px", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 700,
                              border: mockTest.count === n ? "1.5px solid #B8860B" : "1.5px solid #E4E2DA",
                              background: mockTest.count === n ? "#B8860B14" : "#FFFFFF",
                              color: mockTest.count === n ? "#8F6A08" : "#2B2018",
                            }}
                          >
                            {n}
                          </div>
                        ))}
                      </div>
                      <button
                        onClick={startMockTest}
                        disabled={mockTestMode === "chapter" && !mockTestChapter}
                        style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "none", background: (mockTestMode === "chapter" && !mockTestChapter) ? "#E4E2DA" : ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: (mockTestMode === "chapter" && !mockTestChapter) ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                      >
                        <PlayCircle size={17} /> Start Test
                      </button>
                    </div>

                    {Object.keys(subjectCounts).length > 0 && (
                      <div style={{ marginBottom: 32 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 12 }}>Your Tests by Subject</div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          {SUBJECTS.filter((s) => s.id !== "general").map((s) => (
                            <div key={s.id} style={{ flex: "1 1 100px", padding: "12px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#F9F9F7", textAlign: "center" }}>
                              <s.icon size={16} color={s.color} style={{ marginBottom: 4 }} />
                              <div style={{ fontSize: 12, fontWeight: 700, color: "#2B2018" }}>{s.label}</div>
                              <div style={{ fontSize: 10.5, color: "#8C7D6B" }}>{subjectCounts[s.label] || 0} taken</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {mockTestHistory.length > 0 && (
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 4 }}>Your Recent Attempts</div>
                        <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 12 }}>{last7DaysTests.length} test{last7DaysTests.length === 1 ? "" : "s"} in the last 7 days · synced to your account, visible on any device</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {mockTestHistory.slice(0, 8).map((r, i) => {
                            const pct = Math.round((r.score / r.total) * 100);
                            return (
                              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#F9F9F7" }}>
                                <div style={{
                                  width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                                  fontSize: 11, fontWeight: 800, color: "#fff",
                                  background: pct >= 70 ? "#2F6B4A" : pct >= 40 ? "#B8860B" : "#B23B3B",
                                }}>
                                  {pct}%
                                </div>
                                <div style={{ flex: 1 }}>
                                  <div style={{ fontSize: 13, fontWeight: 700, color: "#2B2018" }}>{r.subject}{r.chapter ? ` · ${r.chapter}` : ""} · {r.score}/{r.total}</div>
                                  <div style={{ fontSize: 11, color: "#8C7D6B" }}>{new Date(r.ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
                                </div>
                                {r.wrongTopics && r.wrongTopics.length > 0 && (
                                  <div style={{ fontSize: 10.5, color: "#8C7D6B", textAlign: "right", maxWidth: 140 }}>
                                    Missed: {r.wrongTopics.slice(0, 2).join(", ")}{r.wrongTopics.length > 2 ? "…" : ""}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })() : mockTest.status === "loading" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", fontSize: 13.5 }}>Building your {currentSubject.label} test…</div>
              ) : mockTest.status === "active" ? (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "#8C7D6B" }}>Question {mockTest.currentIndex + 1} of {mockTest.questions.length}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: mockTest.timeLeft < 30 ? "#B23B3B" : "#2B2018" }}>
                      <Timer size={15} /> {formatTimer(mockTest.timeLeft)}
                    </div>
                  </div>
                  <div style={{ height: 4, background: "#F2F2F0", borderRadius: 999, marginBottom: 26, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${((mockTest.currentIndex + 1) / mockTest.questions.length) * 100}%`, background: "#B8860B", transition: "width 0.2s ease" }} />
                  </div>
                  <div style={{ fontSize: 16.5, fontWeight: 600, color: "#2B2018", marginBottom: 22, lineHeight: 1.5 }}>
                    {mockTest.questions[mockTest.currentIndex].question}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 28 }}>
                    {mockTest.questions[mockTest.currentIndex].options.map((opt, oi) => {
                      const isSelected = mockTest.answers[mockTest.currentIndex] === oi;
                      return (
                        <div
                          key={oi}
                          onClick={() => selectMockAnswer(mockTest.currentIndex, oi)}
                          style={{
                            padding: "13px 16px", borderRadius: 12, cursor: "pointer", fontSize: 14.5,
                            border: isSelected ? "1.5px solid #17140F" : "1.5px solid #E4E2DA",
                            background: isSelected ? "#F2F2F0" : "#FFFFFF",
                            color: "#2B2018",
                          }}
                        >
                          {opt}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <button
                      onClick={() => setMockTest((prev) => ({ ...prev, currentIndex: Math.max(0, prev.currentIndex - 1) }))}
                      disabled={mockTest.currentIndex === 0}
                      style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#FFFFFF", color: mockTest.currentIndex === 0 ? "#C7C2B6" : "#2B2018", fontWeight: 600, fontSize: 13.5, cursor: mockTest.currentIndex === 0 ? "default" : "pointer" }}
                    >
                      Previous
                    </button>
                    {mockTest.currentIndex < mockTest.questions.length - 1 ? (
                      <button
                        onClick={() => setMockTest((prev) => ({ ...prev, currentIndex: prev.currentIndex + 1 }))}
                        style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                      >
                        Next
                      </button>
                    ) : (
                      <button
                        onClick={finishMockTest}
                        style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                      >
                        Submit
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ textAlign: "center", marginBottom: 26 }}>
                    <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 4 }}>Your score</div>
                    <div style={{ fontSize: 36, fontWeight: 800, color: "#2B2018" }}>{mockTest.score} / {mockTest.questions.length}</div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 24 }}>
                    {mockTest.questions.map((q, qi) => {
                      const userAnswer = mockTest.answers[qi];
                      const isCorrect = userAnswer === q.correctIndex;
                      return (
                        <div key={qi} style={{ background: "#F2F2F0", borderRadius: 12, padding: 16 }}>
                          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                            {isCorrect ? <CheckCircle2 size={16} color={GREEN} style={{ flexShrink: 0, marginTop: 2 }} /> : <XCircle size={16} color="#B23B3B" style={{ flexShrink: 0, marginTop: 2 }} />}
                            <div style={{ fontSize: 14, fontWeight: 600, color: "#2B2018" }}>{q.question}</div>
                          </div>
                          <div style={{ fontSize: 12.5, color: "#8C7D6B", marginBottom: 4 }}>
                            Correct answer: <span style={{ color: GREEN, fontWeight: 600 }}>{q.options[q.correctIndex]}</span>
                            {!isCorrect && userAnswer !== undefined && <> · Your answer: <span style={{ color: "#B23B3B", fontWeight: 600 }}>{q.options[userAnswer]}</span></>}
                          </div>
                          <div style={{ fontSize: 12.5, color: "#8C7D6B", lineHeight: 1.5 }}>{q.explanation}</div>
                        </div>
                      );
                    })}
                  </div>
                  <button
                    onClick={resetMockTest}
                    style={{ width: "100%", padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                  >
                    <RotateCcw size={15} /> Try Another Test
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Important Topics card */}
          {view === "topics" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {subject === "general" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 320 }}>
                  <BookMarked size={28} color="#B8860B" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 14.5 }}>Pick a subject (Physics, Chemistry, Biology, or Mathematics) from above to see its important topics.</div>
                </div>
              ) : topicsState.status === "setup" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 340 }}>
                  <BookMarked size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>{currentSubject.label} — Important Topics</div>
                  <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 18 }}>High-yield topics for {exam}, by chapter, with what to focus on and practice questions.</div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#8C7D6B", marginBottom: 8 }}>PUC Year</div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 24 }}>
                    {[{ id: "1st", label: "1st PUC" }, { id: "2nd", label: "2nd PUC" }].map((p) => (
                      <div
                        key={p.id}
                        onClick={() => setPucYear(p.id)}
                        style={{
                          padding: "9px 18px", borderRadius: 10, cursor: "pointer", fontSize: 13.5, fontWeight: 700,
                          border: pucYear === p.id ? "1.5px solid #B8860B" : "1.5px solid #E4E2DA",
                          background: pucYear === p.id ? "#B8860B14" : "#FFFFFF",
                          color: pucYear === p.id ? "#8F6A08" : "#2B2018",
                        }}
                      >
                        {p.label}
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={generateTopics}
                    style={{ padding: "13px 26px", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: "pointer" }}
                  >
                    Show Important Topics
                  </button>
                </div>
              ) : topicsState.status === "loading" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", fontSize: 13.5 }}>Finding the highest-yield {currentSubject.label} topics…</div>
              ) : (
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{currentSubject.label} — Important Topics</div>
                  <div style={{ fontSize: 12.5, color: "#8C7D6B", marginBottom: 20 }}>{pucYear} PUC · {exam} level · by chapter, highest weightage first</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 20 }}>
                    {topicsState.list.map((ch, ci) => (
                      <div key={ci} style={{ border: "1px solid #E4E2DA", borderRadius: 14, overflow: "hidden" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", background: "#F2F2F0" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ width: 22, height: 22, borderRadius: 6, background: "#B8860B22", color: "#8F6A08", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{ci + 1}</div>
                            <div style={{ fontSize: 15, fontWeight: 700, color: "#2B2018" }}>{ch.chapter}</div>
                          </div>
                          {ch.weightage && (
                            <div style={{ fontSize: 10.5, fontWeight: 700, color: "#8F6A08", background: "#B8860B14", padding: "3px 9px", borderRadius: 999, whiteSpace: "nowrap" }}>{ch.weightage}</div>
                          )}
                        </div>
                        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                          {(ch.topics || []).map((t, ti) => (
                            <div key={ti} style={{ paddingLeft: 12, borderLeft: "2px solid #E4E2DA" }}>
                              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#2B2018", marginBottom: 3 }}>{t.topic}</div>
                              <div style={{ fontSize: 12, color: "#8C7D6B", lineHeight: 1.5, marginBottom: 2 }}><strong style={{ color: "#2B2018" }}>Why it matters: </strong>{t.why}</div>
                              <div style={{ fontSize: 12, color: "#8C7D6B", lineHeight: 1.5, marginBottom: t.sampleQuestions?.length ? 8 : 0 }}><strong style={{ color: "#2B2018" }}>Focus on: </strong>{t.focus}</div>
                              {t.sampleQuestions?.length > 0 && (
                                <div style={{ background: "#F9F9F7", border: "1px solid #E4E2DA", borderRadius: 8, padding: 10 }}>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 6 }}>Practice questions in this style</div>
                                  {t.sampleQuestions.map((sq, si) => (
                                    <div key={si} style={{ fontSize: 12, color: "#2B2018", lineHeight: 1.5, marginBottom: si < t.sampleQuestions.length - 1 ? 5 : 0 }}>{si + 1}. {sq}</div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => setTopicsState({ status: "setup", list: [] })}
                    style={{ width: "100%", padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                  >
                    <RotateCcw size={15} /> Regenerate
                  </button>
                </div>
              )}
            </div>
          )}

          {view === "pyq" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {subject === "general" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 320 }}>
                  <FileQuestion size={28} color="#B8860B" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 14.5 }}>Pick a subject (Physics, Chemistry, Biology, or Mathematics) from above to see practice questions.</div>
                </div>
              ) : pyqStep === "browse" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 380 }}>
                  <FileQuestion size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>{currentSubject.label} — PYQ Bank</div>
                  <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>How do you want to browse?</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div
                      onClick={() => setPyqStep("puc")}
                      style={{ padding: "18px 20px", borderRadius: 14, border: "1.5px solid #E4E2DA", cursor: "pointer", textAlign: "left" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "#2B2018" }}>By Chapter</div>
                        <span style={{ fontSize: 9.5, fontWeight: 800, color: "#8F6A08", background: "#B8860B1A", padding: "2px 8px", borderRadius: 999, letterSpacing: "0.02em" }}>AI GENERATED</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>Pick your class and a specific chapter to practice</div>
                    </div>
                    <div
                      onClick={() => { setPyqBrowseMode("questions"); setPyqStep("years"); }}
                      style={{ padding: "18px 20px", borderRadius: 14, border: "1.5px solid #E4E2DA", cursor: "pointer", textAlign: "left" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "#2B2018" }}>By Year</div>
                        <span style={{ fontSize: 9.5, fontWeight: 800, color: "#215038", background: "#2F6B4A1A", padding: "2px 8px", borderRadius: 999, letterSpacing: "0.02em" }}>REAL PAPERS</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>Real questions from a specific exam year and set (covers the full syllabus, not split by class)</div>
                    </div>
                    <div
                      onClick={() => { setPyqBrowseMode("pdf"); setPyqStep("years"); }}
                      style={{ padding: "18px 20px", borderRadius: 14, border: "1.5px solid #E4E2DA", cursor: "pointer", textAlign: "left" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "#2B2018" }}>View Original PDF</div>
                        <span style={{ fontSize: 9.5, fontWeight: 800, color: "#1A4D6E", background: "#2B7FB01A", padding: "2px 8px", borderRadius: 999, letterSpacing: "0.02em" }}>EXACT PAPER</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>See the unprocessed paper exactly as printed, for a specific year and set</div>
                    </div>
                  </div>
                </div>
              ) : pyqStep === "puc" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 360 }}>
                  <FileQuestion size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>{currentSubject.label} — By Chapter</div>
                  <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>Which class are you in?</div>
                  <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                    {[{ id: "1st", label: "1st PUC" }, { id: "2nd", label: "2nd PUC" }].map((p) => (
                      <div
                        key={p.id}
                        onClick={() => { setPucYear(p.id); setPyqStep("chapters"); }}
                        style={{
                          padding: "14px 28px", borderRadius: 12, cursor: "pointer", fontSize: 14.5, fontWeight: 700,
                          border: "1.5px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018",
                        }}
                      >
                        {p.label}
                      </div>
                    ))}
                  </div>
                  <div onClick={() => setPyqStep("browse")} style={{ marginTop: 20, fontSize: 12.5, color: "#8C7D6B", cursor: "pointer", textDecoration: "underline" }}>
                    ← Back
                  </div>
                </div>
              ) : pyqStep === "chapters" ? (
                <div style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", marginBottom: 8, textAlign: "center" }}>{pucYear} PUC · {currentSubject.label}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 20, textAlign: "center" }}>Choose a chapter</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {(PUC_SYLLABUS[currentSubject.label]?.[pucYear] || []).map((chapter) => (
                      <div
                        key={chapter}
                        onClick={() => generatePyq("chapter", chapter)}
                        style={{ padding: "13px 16px", borderRadius: 10, border: "1px solid #E4E2DA", cursor: "pointer", fontSize: 13.5, color: "#2B2018", display: "flex", alignItems: "center", justifyContent: "space-between" }}
                      >
                        {chapter}
                        <ChevronDown size={14} color="#8C7D6B" style={{ transform: "rotate(-90deg)" }} />
                      </div>
                    ))}
                  </div>
                  <div onClick={() => setPyqStep("puc")} style={{ marginTop: 18, fontSize: 12.5, color: "#8C7D6B", cursor: "pointer", textDecoration: "underline", textAlign: "center" }}>
                    ← Back
                  </div>
                </div>
              ) : pyqStep === "years" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 380 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", marginBottom: 8 }}>{currentSubject.label} · {exam}{pyqBrowseMode === "pdf" ? " · Original PDF" : ""}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>Choose a year</div>
                  <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 20, fontStyle: "italic" }}>{pyqBrowseMode === "pdf" ? "Opens the real, unprocessed paper in a new tab." : "Real questions from that year's actual paper, where available."}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
                    {[2026, 2025, 2024, 2023, 2022].map((yr) => (
                      <div
                        key={yr}
                        onClick={() => generatePyq("year", String(yr))}
                        style={{ padding: "13px 22px", borderRadius: 12, border: "1.5px solid #E4E2DA", cursor: "pointer", fontSize: 14, fontWeight: 700, color: "#2B2018" }}
                      >
                        {yr}
                      </div>
                    ))}
                  </div>
                  <div onClick={() => setPyqStep("browse")} style={{ marginTop: 20, fontSize: 12.5, color: "#8C7D6B", cursor: "pointer", textDecoration: "underline" }}>
                    ← Back
                  </div>
                </div>
              ) : pyqStep === "sets" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 380 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", marginBottom: 8 }}>{currentSubject.label} · {exam} {pyqSelection}{pyqBrowseMode === "pdf" ? " · Original PDF" : ""}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>Choose a set</div>
                  <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 20, fontStyle: "italic" }}>{pyqBrowseMode === "pdf" ? "Opens that booklet's PDF in a new tab." : "Each year is released as multiple question booklets — pick the set code."}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
                    {["50", "60", "70", "80"].map((setNum) => (
                      <div
                        key={setNum}
                        onClick={() => selectPyqSet(setNum)}
                        style={{ padding: "13px 22px", borderRadius: 12, border: "1.5px solid #E4E2DA", cursor: "pointer", fontSize: 14, fontWeight: 700, color: "#2B2018" }}
                      >
                        Set {setNum}
                      </div>
                    ))}
                  </div>
                  <div onClick={() => setPyqStep("years")} style={{ marginTop: 20, fontSize: 12.5, color: "#8C7D6B", cursor: "pointer", textDecoration: "underline" }}>
                    ← Back
                  </div>
                </div>
              ) : pyqStep === "unavailable" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 360 }}>
                  <FileQuestion size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>{exam} {pyqSelection}{pyqSetNumber ? ` Set ${pyqSetNumber}` : ""} not added yet</div>
                  <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>{pyqBrowseMode === "pdf" ? "We haven't uploaded the original PDF for this one yet." : `We haven't stored a real ${currentSubject.label} paper for this one yet.`} Try another set or year, or browse by chapter instead.</div>
                  <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                    <button
                      onClick={() => setPyqStep("sets")}
                      style={{ padding: "11px 20px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                    >
                      ← Try Another Set
                    </button>
                    <button
                      onClick={() => setPyqStep("years")}
                      style={{ padding: "11px 20px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                    >
                      ← Try Another Year
                    </button>
                    <button
                      onClick={() => setPyqStep("puc")}
                      style={{ padding: "11px 20px", borderRadius: 10, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                    >
                      Browse by Chapter
                    </button>
                  </div>
                </div>
              ) : pyqStep === "loading" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", fontSize: 13.5 }}>Building {currentSubject.label} practice questions…</div>
              ) : (
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{currentSubject.label} — {pyqSelectionType === "chapter" ? pyqSelection : `${exam} ${pyqSelection}${pyqSetNumber ? ` (Set ${pyqSetNumber})` : ""}`}</div>
                  <div style={{ fontSize: 12.5, color: "#8C7D6B", marginBottom: 20 }}>{pyqSelectionType === "chapter" ? `${pucYear} PUC · ` : ""}{exam} level · tap a question to reveal the answer and full solution</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
                    {pyqList.map((q, qi) => {
                      const isOpen = expandedPyqIndex === qi;
                      return (
                        <div key={qi} style={{ border: "1px solid #E4E2DA", borderRadius: 14, overflow: "hidden" }}>
                          <div
                            onClick={() => setExpandedPyqIndex(isOpen ? null : qi)}
                            style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "14px 16px", background: "#F2F2F0", cursor: "pointer" }}
                          >
                            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                              <div style={{ width: 22, height: 22, borderRadius: 6, background: "#B8860B22", color: "#8F6A08", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 }}>{qi + 1}</div>
                              <div>
                                <div style={{ fontSize: 13.5, fontWeight: 700, color: "#2B2018", lineHeight: 1.5 }}>{q.question}</div>
                                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                                  <span style={{ fontSize: 10, fontWeight: 700, color: "#8F6A08", background: "#B8860B14", padding: "2px 8px", borderRadius: 999 }}>{q.topic}</span>
                                  <span style={{ fontSize: 10, fontWeight: 700, color: "#8C7D6B", background: "#F9F9F7", border: "1px solid #E4E2DA", padding: "2px 8px", borderRadius: 999 }}>{q.difficulty}</span>
                                </div>
                              </div>
                            </div>
                            <ChevronDown size={16} color="#8C7D6B" style={{ flexShrink: 0, marginTop: 3, transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }} />
                          </div>
                          {isOpen && (
                            <div style={{ padding: 16 }}>
                              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                                {(q.options || []).map((opt, oi) => (
                                  <div
                                    key={oi}
                                    style={{
                                      display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 10, fontSize: 13,
                                      border: oi === q.correctIndex ? "1.5px solid #2F6B4A" : "1px solid #E4E2DA",
                                      background: oi === q.correctIndex ? "#2F6B4A14" : "#FFFFFF",
                                      color: oi === q.correctIndex ? "#215038" : "#2B2018",
                                      fontWeight: oi === q.correctIndex ? 700 : 400,
                                    }}
                                  >
                                    {oi === q.correctIndex ? <CheckCircle2 size={15} color="#2F6B4A" style={{ flexShrink: 0 }} /> : <div style={{ width: 15, flexShrink: 0 }} />}
                                    {opt}
                                  </div>
                                ))}
                              </div>
                              {q.correctIndex === null && (
                                <div style={{ background: "#FFF4E5", border: "1px solid #E8C468", borderRadius: 10, padding: "8px 12px", marginBottom: 10, fontSize: 11.5, color: "#8F6A08", fontWeight: 700 }}>
                                  ⚠ Answer not confidently resolved — see note below
                                </div>
                              )}
                              <div style={{ background: "#F9F9F7", border: "1px solid #E4E2DA", borderRadius: 10, padding: 12 }}>
                                <div style={{ fontSize: 10, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 6 }}>Step-by-step solution</div>
                                <div style={{ fontSize: 12.5, color: "#2B2018", lineHeight: 1.6 }}>{q.solution}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <button
                      onClick={() => setPyqStep(pyqSelectionType === "chapter" ? "chapters" : "years")}
                      style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 14, cursor: "pointer" }}
                    >
                      ← Pick Another
                    </button>
                    <button
                      onClick={() => generatePyq(pyqSelectionType, pyqSelection)}
                      style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                    >
                      <RotateCcw size={15} /> New Set
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {view === "tricks" && (
            <Tricks
              subjectLabel={currentSubject.label}
              exam={exam}
              isMobile={isMobile}
              uid={user?.uid || null}
              askAi={askAi}
              seedQuestion={trickSeed}
            />
          )}

          {view === "formulas" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {subject === "general" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 320 }}>
                  <Sigma size={28} color="#B8860B" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 14.5 }}>Pick Physics, Chemistry, or Mathematics from above to browse formulas.</div>
                </div>
              ) : !FORMULA_BANK[currentSubject.label] ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 320 }}>
                  <Sigma size={28} color="#B8860B" style={{ marginBottom: 12 }} />
                  <div style={{ fontSize: 14.5 }}>{currentSubject.label} is fact/process-based rather than formula-based, so it isn't covered here. Try Physics, Chemistry, or Mathematics.</div>
                </div>
              ) : (
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{currentSubject.label} — Formula Bank</div>
                  <div style={{ fontSize: 12, color: "#8C7D6B", marginBottom: 18 }}>A curated, verified reference — not exhaustive, but the core formulas you need most</div>

                  <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                    {[{ id: "1st", label: "1st PUC" }, { id: "2nd", label: "2nd PUC" }].map((p) => (
                      <div
                        key={p.id}
                        onClick={() => { setFormulaPucYear(p.id); setFormulaChapter(""); }}
                        style={{ padding: "6px 16px", borderRadius: 999, cursor: "pointer", fontSize: 12.5, fontWeight: 700, border: formulaPucYear === p.id ? "1.5px solid #B8860B" : "1px solid #E4E2DA", background: formulaPucYear === p.id ? "#B8860B14" : "#FFFFFF", color: formulaPucYear === p.id ? "#8F6A08" : "#2B2018" }}
                      >
                        {p.label}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 200px", maxWidth: 260 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 8 }}>Chapters</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 480, overflowY: "auto" }}>
                        {Object.keys(FORMULA_BANK[currentSubject.label]?.[formulaPucYear] || {}).map((chapter) => (
                          <div
                            key={chapter}
                            onClick={() => setFormulaChapter(chapter)}
                            style={{ padding: "9px 12px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, border: formulaChapter === chapter ? "1.5px solid #B8860B" : "1px solid #E4E2DA", background: formulaChapter === chapter ? "#B8860B14" : "#F9F9F7", color: "#2B2018" }}
                          >
                            {chapter}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ flex: "2 1 320px", minWidth: 0 }}>
                      {!formulaChapter ? (
                        <div style={{ color: "#8C7D6B", fontSize: 13, padding: "20px 0" }}>← Pick a chapter to see its formulas</div>
                      ) : (
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 700, color: "#2B2018", marginBottom: 14 }}>{formulaChapter}</div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                            {(FORMULA_BANK[currentSubject.label]?.[formulaPucYear]?.[formulaChapter] || []).map((f, i) => (
                              <div key={i} style={{ padding: "12px 14px", borderRadius: 10, border: "1px solid #E4E2DA", background: "#F9F9F7" }}>
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#8F6A08", marginBottom: 4 }}>{f.name}</div>
                                <div style={{ fontSize: 14, color: "#2B2018", fontFamily: "'SF Mono', Consolas, monospace" }}>{renderFormula(f.formula)}</div>
                                {f.note && <div style={{ fontSize: 11, color: "#8C7D6B", marginTop: 4 }}>{f.note}</div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {view === "rankpredictor" && exam === "Boards" ? (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", maxWidth: 340 }}>
                <TrendingUp size={26} color="#B8860B" style={{ marginBottom: 12 }} />
                <div style={{ fontSize: 14.5, fontWeight: 600, color: "#2B2018", marginBottom: 6 }}>Rank Predictor isn't for Boards</div>
                <div style={{ fontSize: 12.5, lineHeight: 1.6 }}>Board exams don't have an all-India competitive rank the way NEET, JEE, and KCET do — switch to one of those exam modes to use this tool.</div>
              </div>
            </div>
          ) : view === "rankpredictor" && (() => {
            const marks = parseFloat(rankMarksInput);
            const puc = parseFloat(rankPucInput);
            const hasValidMarks = !isNaN(marks) && marks >= 0;
            const maxMarks = exam === "NEET" ? 720 : exam === "JEE" ? 300 : 180;

            let result = null;
            if (hasValidMarks) {
              if (exam === "NEET") result = { type: "neet", data: predictNeetRank(Math.min(marks, 720)) };
              else if (exam === "JEE") result = { type: "jee", data: predictJeeRank(Math.min(marks, 300)) };
              else if (exam === "KCET" && !isNaN(puc) && puc >= 0 && puc <= 100) result = { type: "kcet", data: predictKcetRank(Math.min(marks, 180), puc) };
            }

            return (
              <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
                <div style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}>
                  <div style={{ textAlign: "center", marginBottom: 18 }}>
                    <TrendingUp size={26} color="#B8860B" style={{ marginBottom: 10 }} />
                    <div style={{ fontSize: 17, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{exam} Rank Predictor</div>
                    <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>Based on real official data — not a guarantee</div>
                  </div>

                  <div style={{ background: "#FFF4E9", border: "1px solid #E9C99A", borderRadius: 12, padding: "12px 14px", marginBottom: 20, fontSize: 11.5, color: "#7A5A1E", lineHeight: 1.5 }}>
                    ⚠️ Rank at the same score changes a lot year to year depending on how hard that year's paper was, and how many students appeared. Treat this as a planning range, not a promised rank — your actual result depends on the specific year's difficulty.
                  </div>

                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "#2B2018", marginBottom: 6 }}>Your {exam} score (out of {maxMarks})</div>
                    <input
                      type="number"
                      value={rankMarksInput}
                      onChange={(e) => setRankMarksInput(e.target.value)}
                      placeholder={`e.g. ${exam === "NEET" ? "550" : exam === "JEE" ? "180" : "130"}`}
                      style={{ width: "100%", padding: "11px 14px", borderRadius: 10, border: "1.5px solid #E4E2DA", fontSize: 14, boxSizing: "border-box" }}
                    />
                  </div>

                  {exam === "KCET" && (
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: "#2B2018", marginBottom: 6 }}>Your 2nd PUC PCM percentage</div>
                      <input
                        type="number"
                        value={rankPucInput}
                        onChange={(e) => setRankPucInput(e.target.value)}
                        placeholder="e.g. 92"
                        style={{ width: "100%", padding: "11px 14px", borderRadius: 10, border: "1.5px solid #E4E2DA", fontSize: 14, boxSizing: "border-box" }}
                      />
                      <div style={{ fontSize: 11, color: "#8C7D6B", marginTop: 5 }}>KCET rank isn't based on exam marks alone — KEA uses 50% KCET marks + 50% your actual 2nd PUC PCM %. Both are needed for a real estimate.</div>
                    </div>
                  )}

                  {!result && exam === "KCET" && hasValidMarks && (
                    <div style={{ fontSize: 12.5, color: "#B23B3B", marginBottom: 16 }}>Enter your 2nd PUC PCM percentage too — KCET rank can't be estimated from exam marks alone.</div>
                  )}

                  {result?.type === "neet" && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 10 }}>Estimated AIR Range</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
                        {result.data.y2025 && (
                          <div style={{ padding: "14px 16px", borderRadius: 12, border: "1px solid #E4E2DA", background: "#F9F9F7" }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: "#8F6A08", marginBottom: 4 }}>IF PAPER IS HARD (like NEET 2025)</div>
                            <div style={{ fontSize: 18, fontWeight: 800, color: "#2B2018" }}>AIR {result.data.y2025[0].toLocaleString("en-IN")} – {result.data.y2025[1].toLocaleString("en-IN")}</div>
                          </div>
                        )}
                        {result.data.y2024 && (
                          <div style={{ padding: "14px 16px", borderRadius: 12, border: "1px solid #E4E2DA", background: "#F9F9F7" }}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: "#8F6A08", marginBottom: 4 }}>IF PAPER IS EASIER (like NEET 2024)</div>
                            <div style={{ fontSize: 18, fontWeight: 800, color: "#2B2018" }}>AIR {result.data.y2024[0].toLocaleString("en-IN")} – {result.data.y2024[1].toLocaleString("en-IN")}</div>
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: 11.5, color: "#8C7D6B", lineHeight: 1.5 }}>The gap between these two is real, not an error — {marks} marks genuinely meant very different ranks in 2024 vs 2025 because the papers were so differently difficult. Your actual rank will likely land somewhere in this general zone, closer to whichever year's difficulty your exam resembles.</div>
                    </div>
                  )}

                  {result?.type === "jee" && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 10 }}>Estimated Rank Range</div>
                      {result.data ? (
                        <div style={{ padding: "14px 16px", borderRadius: 12, border: "1px solid #E4E2DA", background: "#F9F9F7", marginBottom: 14 }}>
                          <div style={{ fontSize: 20, fontWeight: 800, color: "#2B2018" }}>Rank {result.data[0].toLocaleString("en-IN")} – {result.data[1].toLocaleString("en-IN")}</div>
                        </div>
                      ) : (
                        <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 14 }}>Score out of range — try a value between 0 and 300.</div>
                      )}
                      <div style={{ fontSize: 11.5, color: "#B23B3B", lineHeight: 1.5 }}>Important: JEE Main uses normalized percentiles, not raw marks — NTA doesn't officially publish a marks-to-rank table. This estimate is built from third-party data that disagreed by 40-80 marks at the same percentile in our own research, so treat this range as a rough zone, not a precise figure — wider than the NEET estimate above.</div>
                    </div>
                  )}

                  {result?.type === "kcet" && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 10 }}>Estimated Rank Range</div>
                      <div style={{ padding: "14px 16px", borderRadius: 12, border: "1px solid #E4E2DA", background: "#F9F9F7", marginBottom: 10 }}>
                        <div style={{ fontSize: 11, color: "#8C7D6B", marginBottom: 4 }}>Combined merit score: {result.data.combined}%</div>
                        {result.data.range ? (
                          <div style={{ fontSize: 20, fontWeight: 800, color: "#2B2018" }}>Rank {result.data.range[0].toLocaleString("en-IN")} – {result.data.range[1].toLocaleString("en-IN")}</div>
                        ) : (
                          <div style={{ fontSize: 13, color: "#8C7D6B" }}>Out of predictable range</div>
                        )}
                      </div>
                      <div style={{ fontSize: 11.5, color: "#8C7D6B", lineHeight: 1.5 }}>Based on KEA's real 50:50 formula (KCET marks + 2nd PUC PCM%), calibrated against 2025 KCET data (~3 lakh candidates). Board-mark normalization across different boards can shift this somewhat.</div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {view === "revision" && (() => {
            const dueTopics = analyzeTopicRecency();
            return (
              <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
                <div style={{ maxWidth: 520, margin: "0 auto", width: "100%" }}>
                  <div style={{ textAlign: "center", marginBottom: 22 }}>
                    <Brain size={26} color="#B8860B" style={{ marginBottom: 10 }} />
                    <div style={{ fontSize: 17, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>Revision Reminders</div>
                    <div style={{ fontSize: 12.5, color: "#8C7D6B" }}>Topics you're about to forget, resurfaced before you do</div>
                  </div>

                  {dueTopics.length === 0 ? (
                    <div style={{ textAlign: "center", color: "#8C7D6B", fontSize: 13, padding: "30px 0" }}>
                      Nothing due for review yet. As you ask doubts and take mock tests, topics you haven't touched in 3+ days will show up here.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {dueTopics.map((t, i) => {
                        const urgency = t.daysSince >= 30 ? { label: "LONG OVERDUE", color: "#B23B3B" } : t.daysSince >= 14 ? { label: "OVERDUE", color: "#B8860B" } : t.daysSince >= 7 ? { label: "DUE SOON", color: "#8F6A08" } : { label: "COMING UP", color: "#8C7D6B" };
                        return (
                          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: 12, border: "1px solid #E4E2DA", background: "#F9F9F7" }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3, flexWrap: "wrap" }}>
                                <span style={{ fontSize: 9.5, fontWeight: 800, color: urgency.color, background: `${urgency.color}14`, padding: "2px 8px", borderRadius: 999 }}>{urgency.label}</span>
                                <span style={{ fontSize: 10.5, color: "#8C7D6B" }}>{t.subject}</span>
                              </div>
                              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#2B2018" }}>{t.topic}</div>
                              <div style={{ fontSize: 11, color: "#8C7D6B" }}>Last studied {t.daysSince} day{t.daysSince === 1 ? "" : "s"} ago</div>
                            </div>
                            <button
                              onClick={() => startRecallCheck(t.subject, t.topic)}
                              style={{ padding: "9px 14px", borderRadius: 10, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer", flexShrink: 0, whiteSpace: "nowrap" }}
                            >
                              Quick Check
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {view === "studyplan" && (
            <div className="ibuddie-chat-card" style={{ flex: 1, background: "#FFFFFF", borderRadius: 18, border: "1px solid #E4E2DA", padding: 28, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}>
              {!studyExamDate || studyPlanStep === "setup" ? (
                <div style={{ margin: "auto", textAlign: "center", maxWidth: 360 }}>
                  <Target size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>Study Plan</div>
                  <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 22 }}>When is your {exam} exam?</div>
                  <input
                    type="date"
                    value={studyExamDate}
                    onChange={(e) => setStudyExamDate(e.target.value)}
                    style={{ padding: "12px 16px", borderRadius: 10, border: "1.5px solid #E4E2DA", fontSize: 14, color: "#2B2018", marginBottom: 18 }}
                  />
                  <div>
                    <button
                      disabled={!studyExamDate}
                      onClick={() => {
                        localStorage.setItem("ibuddie_exam_date", studyExamDate);
                        if (user?.uid) {
                          setDoc(doc(db, "users", user.uid, "studyPlan", "current"), { examDate: studyExamDate }, { merge: true }).catch((e) =>
                            console.error("Failed to save exam date to Firestore:", e)
                          );
                        }
                        setStudyPlanStep("analysis");
                      }}
                      style={{ padding: "13px 26px", borderRadius: 12, border: "none", background: studyExamDate ? ACCENT : "#E4E2DA", color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: studyExamDate ? "pointer" : "not-allowed" }}
                    >
                      Continue
                    </button>
                  </div>
                </div>
              ) : studyPlanStep === "loading" ? (
                <div style={{ margin: "auto", textAlign: "center", color: "#8C7D6B", fontSize: 13.5 }}>Building your personalized study plan…</div>
              ) : studyPlanStep === "plan" ? (() => {
                const allSubjects = [...new Set(studyPlan.map((d) => d.subject))];
                const totalTasks = studyPlan.reduce((sum, d) => sum + (d.tasks?.length || 0), 0);
                const completedCount = Object.keys(studyPlanCompletedTasks).length;
                const overallPercent = totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;
                const subjectStats = allSubjects.map((subj) => {
                  const subjDays = studyPlan.filter((d) => d.subject === subj);
                  const subjTotal = subjDays.reduce((sum, d) => sum + (d.tasks?.length || 0), 0);
                  const subjDone = subjDays.reduce((sum, d) => sum + (d.tasks || []).filter((_, ti) => studyPlanCompletedTasks[`${d.day}-${ti}`]).length, 0);
                  return { subject: subj, percent: subjTotal > 0 ? Math.round((subjDone / subjTotal) * 100) : 0, done: subjDone, total: subjTotal };
                });
                const daysSinceGenerated = studyPlanGeneratedAt ? Math.floor((Date.now() - studyPlanGeneratedAt) / 86400000) + 1 : 1;
                const currentDay = studyPlan.find((d) => d.day === selectedStudyDay) || studyPlan[0];
                const topWeakTopic = analyzeWeakTopics();
                const focusEntry = Object.entries(topWeakTopic).sort((a, b) => (b[1][0]?.count || 0) - (a[1][0]?.count || 0))[0];
                const RING_R = 44, RING_C = 2 * Math.PI * 44;

                return (
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 8 }}>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018" }}>Your {studyPlan.length}-Day Plan</div>
                      <div
                        onClick={() => {
                          localStorage.removeItem("ibuddie_exam_date");
                          setStudyExamDate("");
                          setStudyPlan([]);
                          setStudyPlanCompletedTasks({});
                          setStudyPlanStep("setup");
                          if (user?.uid) {
                            deleteDoc(doc(db, "users", user.uid, "studyPlan", "current")).catch((e) =>
                              console.error("Failed to clear study plan from Firestore:", e)
                            );
                          }
                        }}
                        style={{ fontSize: 12, color: "#8C7D6B", cursor: "pointer", textDecoration: "underline" }}
                      >
                        Change exam date
                      </div>
                    </div>

                    {/* Overall progress ring + subject breakdown */}
                    <div style={{ display: "flex", gap: 24, alignItems: "center", marginBottom: 24, flexWrap: "wrap" }}>
                      <div style={{ position: "relative", width: 110, height: 110, flexShrink: 0 }}>
                        <svg width={110} height={110} style={{ transform: "rotate(-90deg)" }}>
                          <circle cx={55} cy={55} r={RING_R} fill="none" stroke="#E4E2DA" strokeWidth={10} />
                          <circle
                            cx={55} cy={55} r={RING_R} fill="none" stroke={ACCENT} strokeWidth={10} strokeLinecap="round"
                            strokeDasharray={RING_C} strokeDashoffset={RING_C - (overallPercent / 100) * RING_C}
                            style={{ transition: "stroke-dashoffset 0.3s ease" }}
                          />
                        </svg>
                        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                          <div style={{ fontSize: 20, fontWeight: 800, color: "#2B2018" }}>{overallPercent}%</div>
                          <div style={{ fontSize: 9, color: "#8C7D6B" }}>{completedCount}/{totalTasks} tasks</div>
                        </div>
                      </div>
                      <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 10 }}>
                        {subjectStats.map((s) => (
                          <div key={s.subject}>
                            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                              <span style={{ fontSize: 12, fontWeight: 700, color: "#2B2018" }}>{s.subject}</span>
                              <span style={{ fontSize: 11, color: "#8C7D6B" }}>{s.done}/{s.total}</span>
                            </div>
                            <div style={{ height: 5, borderRadius: 999, background: "#E4E2DA", overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${s.percent}%`, background: ACCENT, borderRadius: 999 }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Week strip */}
                    <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 8, marginBottom: 18 }}>
                      {studyPlan.map((d) => {
                        const dayTotal = d.tasks?.length || 0;
                        const dayDone = (d.tasks || []).filter((_, ti) => studyPlanCompletedTasks[`${d.day}-${ti}`]).length;
                        const isFullyDone = dayTotal > 0 && dayDone === dayTotal;
                        const isSelected = selectedStudyDay === d.day;
                        const isToday = daysSinceGenerated === d.day;
                        return (
                          <div
                            key={d.day}
                            onClick={() => setSelectedStudyDay(d.day)}
                            style={{
                              flexShrink: 0, width: 52, padding: "8px 0", borderRadius: 10, textAlign: "center", cursor: "pointer",
                              background: isSelected ? ACCENT : "#F9F9F7",
                              border: isToday && !isSelected ? `1.5px solid ${ACCENT}` : "1px solid #E4E2DA",
                            }}
                          >
                            <div style={{ fontSize: 9, fontWeight: 700, color: isSelected ? "#fff" : "#8C7D6B" }}>DAY</div>
                            <div style={{ fontSize: 14, fontWeight: 800, color: isSelected ? "#fff" : "#2B2018", marginBottom: 3 }}>{d.day}</div>
                            {isFullyDone ? (
                              <CheckCircle2 size={12} color={isSelected ? "#fff" : "#2F6B4A"} style={{ margin: "0 auto" }} />
                            ) : (
                              <div style={{ width: 5, height: 5, borderRadius: "50%", margin: "0 auto", background: isSelected ? "#fff" : "#E4E2DA" }} />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Selected day detail */}
                    {currentDay && (
                      <div style={{ border: "1px solid #E4E2DA", borderRadius: 14, padding: 18, marginBottom: 18 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: "#8F6A08", textTransform: "uppercase" }}>{currentDay.subject}</div>
                          {currentDay.difficulty && <span style={{ fontSize: 9, fontWeight: 700, color: "#8C7D6B", background: "#F9F9F7", border: "1px solid #E4E2DA", padding: "1px 7px", borderRadius: 999 }}>{currentDay.difficulty}</span>}
                        </div>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "#2B2018", marginBottom: 2 }}>{currentDay.topic || currentDay.focus}</div>
                        {currentDay.timeEstimate && <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 14 }}>~{currentDay.timeEstimate}</div>}
                        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: currentDay.note ? 12 : 0 }}>
                          {(currentDay.tasks || []).map((task, ti) => {
                            const done = !!studyPlanCompletedTasks[`${currentDay.day}-${ti}`];
                            return (
                              <div
                                key={ti}
                                onClick={() => toggleStudyTaskComplete(currentDay.day, ti)}
                                style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 12px", borderRadius: 9, cursor: "pointer", background: done ? "#F2F2F0" : "#F9F9F7", border: "1px solid #E4E2DA" }}
                              >
                                {done ? <CheckCircle2 size={17} color="#2F6B4A" style={{ flexShrink: 0 }} /> : <div style={{ width: 17, height: 17, borderRadius: "50%", border: "1.5px solid #E4E2DA", flexShrink: 0 }} />}
                                <span style={{ fontSize: 12.5, color: "#2B2018", textDecoration: done ? "line-through" : "none", opacity: done ? 0.6 : 1 }}>{task}</span>
                              </div>
                            );
                          })}
                        </div>
                        {currentDay.note && <div style={{ fontSize: 11.5, color: "#8C7D6B", fontStyle: "italic" }}>{currentDay.note}</div>}
                      </div>
                    )}

                    {/* Focus topic */}
                    {focusEntry && (
                      <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: 14, background: "#B8860B0D", border: `1px solid ${ACCENT}33`, marginBottom: 18 }}>
                        <Target size={22} color="#B8860B" style={{ flexShrink: 0 }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: "#2B2018" }}>{focusEntry[1][0]?.topic}</div>
                          <div style={{ fontSize: 11.5, color: "#8C7D6B" }}>You're weakest here — based on your doubts and mock test results</div>
                        </div>
                        <button
                          onClick={() => {
                            const subj = SUBJECTS.find((s) => s.label === focusEntry[0]);
                            if (subj) setSubject(subj.id);
                            setInput(`Can you help me understand ${focusEntry[1][0]?.topic}?`);
                            setView("doubt");
                          }}
                          style={{ padding: "8px 16px", borderRadius: 10, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 12.5, cursor: "pointer", flexShrink: 0 }}
                        >
                          Start Now
                        </button>
                      </div>
                    )}

                    <button
                      onClick={generateStudyPlan}
                      style={{ width: "100%", padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                    >
                      <RotateCcw size={15} /> Regenerate Plan
                    </button>
                  </div>
                );
              })() : (() => {
                const weakTopics = analyzeWeakTopics();
                const hasData = Object.keys(weakTopics).length > 0;
                const examHasPassed = new Date(studyExamDate) <= new Date();
                return (
                  <div style={{ margin: "auto", textAlign: "center", maxWidth: 420 }}>
                    <Target size={28} color="#B8860B" style={{ marginBottom: 14 }} />
                    <div style={{ fontSize: 18, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>
                      {examHasPassed
                        ? "Exam date has passed"
                        : `${Math.max(1, Math.ceil((new Date(studyExamDate) - new Date()) / 86400000))} days until ${exam}`}
                    </div>
                    {examHasPassed && (
                      <div
                        onClick={() => {
                          localStorage.removeItem("ibuddie_exam_date");
                          setStudyExamDate("");
                          setStudyPlanStep("setup");
                        }}
                        style={{ fontSize: 12.5, color: "#8F6A08", fontWeight: 700, cursor: "pointer", textDecoration: "underline", marginBottom: 18 }}
                      >
                        Update your exam date →
                      </div>
                    )}
                    {!hasData ? (
                      <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 6 }}>
                        Ask a few doubts in Doubt Desk first — your study plan is built from the topics you've actually struggled with, and there's no history yet.
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 20 }}>Based on your real doubt history, here's what you've asked about most:</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 24, textAlign: "left" }}>
                          {Object.entries(weakTopics).map(([subj, topics]) => (
                            <div key={subj}>
                              <div style={{ fontSize: 11, fontWeight: 800, color: "#8F6A08", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 6 }}>{subj}</div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                {topics.map((t) => (
                                  <div key={t.topic} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", borderRadius: 8, background: "#F9F9F7", border: "1px solid #E4E2DA" }}>
                                    <span style={{ fontSize: 12.5, color: "#2B2018" }}>{t.topic}</span>
                                    <span style={{ fontSize: 10.5, fontWeight: 700, color: "#8C7D6B" }}>weakness score: {t.count}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                        {!examHasPassed && (
                          <button
                            onClick={generateStudyPlan}
                            style={{ padding: "13px 26px", borderRadius: 12, border: "none", background: ACCENT, color: "#fff", fontWeight: 700, fontSize: 14.5, cursor: "pointer" }}
                          >
                            Generate My Study Plan
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Achievements modal */}
          {achievementsOpen && (
            <div
              onClick={() => setAchievementsOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}
            >
              <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFFFFF", borderRadius: 18, padding: 24, width: 380, maxHeight: "85vh", overflowY: "auto" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018" }}>Your Progress</div>
                  <XCircle size={18} color="#8C7D6B" style={{ cursor: "pointer" }} onClick={() => setAchievementsOpen(false)} />
                </div>

                <div style={{ display: "flex", gap: 10, marginBottom: 22 }}>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: "#FFF4E9" }}>
                    <Flame size={20} color="#D9720D" fill="#D9720D" style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#2B2018" }}>{streakData.current}</div>
                    <div style={{ fontSize: 10, color: "#8C7D6B" }}>Day Streak</div>
                  </div>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: "#F2F2F0" }}>
                    <Award size={20} color="#8F6A08" style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#2B2018" }}>{streakData.longest}</div>
                    <div style={{ fontSize: 10, color: "#8C7D6B" }}>Best Streak</div>
                  </div>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: "#EBF3EE" }}>
                    <Sparkles size={20} color="#2F6B4A" style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: "#2B2018" }}>{xp}</div>
                    <div style={{ fontSize: 10, color: "#8C7D6B" }}>Total XP</div>
                  </div>
                </div>

                <div style={{ fontSize: 12, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 12 }}>
                  Badges ({badges.length}/{BADGE_DEFS.length})
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {BADGE_DEFS.map((b) => {
                    const earned = badges.includes(b.id);
                    return (
                      <div key={b.id} style={{ padding: "12px 10px", borderRadius: 10, border: "1px solid #E4E2DA", background: earned ? "#B8860B0D" : "#F9F9F7", textAlign: "center", opacity: earned ? 1 : 0.5 }}>
                        <div style={{ fontSize: 22, marginBottom: 4, filter: earned ? "none" : "grayscale(1)" }}>{b.emoji}</div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: "#2B2018" }}>{b.label}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Recall Check modal */}
          {recallCheck && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}>
              <div style={{ background: "#FFFFFF", borderRadius: 18, padding: 24, width: 420, maxHeight: "85vh", overflowY: "auto" }}>
                {recallCheck.status === "loading" ? (
                  <div style={{ textAlign: "center", padding: "30px 0", color: "#8C7D6B", fontSize: 13.5 }}>Building your recall check on {recallCheck.topic}…</div>
                ) : recallCheck.status === "active" ? (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#8F6A08", textTransform: "uppercase" }}>{recallCheck.topic}</div>
                      <XCircle size={17} color="#8C7D6B" style={{ cursor: "pointer" }} onClick={() => setRecallCheck(null)} />
                    </div>
                    <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 16 }}>Question {recallCheck.currentIndex + 1} of {recallCheck.questions.length}</div>
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: "#2B2018", marginBottom: 16 }}>{recallCheck.questions[recallCheck.currentIndex].question}</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
                      {recallCheck.questions[recallCheck.currentIndex].options.map((opt, oi) => (
                        <div
                          key={oi}
                          onClick={() => answerRecallQuestion(oi)}
                          style={{
                            padding: "11px 14px", borderRadius: 10, cursor: "pointer", fontSize: 13,
                            border: recallCheck.answers[recallCheck.currentIndex] === oi ? "1.5px solid #B8860B" : "1px solid #E4E2DA",
                            background: recallCheck.answers[recallCheck.currentIndex] === oi ? "#B8860B14" : "#F9F9F7",
                          }}
                        >
                          {opt}
                        </div>
                      ))}
                    </div>
                    {recallCheck.currentIndex < recallCheck.questions.length - 1 ? (
                      <button
                        disabled={recallCheck.answers[recallCheck.currentIndex] === undefined}
                        onClick={() => setRecallCheck((prev) => ({ ...prev, currentIndex: prev.currentIndex + 1 }))}
                        style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "none", background: recallCheck.answers[recallCheck.currentIndex] === undefined ? "#E4E2DA" : ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: recallCheck.answers[recallCheck.currentIndex] === undefined ? "not-allowed" : "pointer" }}
                      >
                        Next
                      </button>
                    ) : (
                      <button
                        disabled={recallCheck.answers[recallCheck.currentIndex] === undefined}
                        onClick={finishRecallCheck}
                        style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "none", background: recallCheck.answers[recallCheck.currentIndex] === undefined ? "#E4E2DA" : ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: recallCheck.answers[recallCheck.currentIndex] === undefined ? "not-allowed" : "pointer" }}
                      >
                        Finish
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ textAlign: "center" }}>
                    <CheckCircle2 size={28} color="#2F6B4A" style={{ marginBottom: 10 }} />
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 4 }}>{recallCheck.score}/{recallCheck.questions.length} correct</div>
                    <div style={{ fontSize: 12.5, color: "#8C7D6B", marginBottom: 18 }}>{recallCheck.topic} is refreshed — it'll come back around again in a few days.</div>
                    <button
                      onClick={() => setRecallCheck(null)}
                      style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "1px solid #E4E2DA", background: "#FFFFFF", color: "#2B2018", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* New badge toast */}
          {newBadgeToast && (
            <div style={{ position: "fixed", top: 24, left: "50%", transform: "translateX(-50%)", zIndex: 100, background: "#2B2018", color: "#fff", padding: "12px 22px", borderRadius: 999, display: "flex", alignItems: "center", gap: 10, boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
              <span style={{ fontSize: 20 }}>{newBadgeToast.emoji}</span>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Badge Earned!</div>
                <div style={{ fontSize: 11, color: "#D9C9AE" }}>{newBadgeToast.label}</div>
              </div>
            </div>
          )}

          {/* Settings modal */}
          {settingsOpen && (
            <div
              onClick={() => setSettingsOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
            >
              <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFFFFF", borderRadius: 18, padding: 24, width: 340, maxHeight: "85vh", overflowY: "auto" }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#2B2018", marginBottom: 16 }}>Settings</div>
                <div style={{ fontSize: 12.5, color: "#8C7D6B", marginBottom: 4 }}>Signed in as</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#2B2018", marginBottom: 18 }}>{user?.name || "—"}</div>

                <div style={{ fontSize: 11, fontWeight: 700, color: "#8C7D6B", textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 10, paddingTop: 10, borderTop: "1px solid #E4E2DA" }}>Subscriptions</div>
                {MODEL_ORDER.map((key) => {
                  const m = MODELS[key];
                  const isSubbed = m.upgradable && subscriptions[key]?.active;
                  const periodLabel = m.period === "month" ? "this month" : "today";
                  return (
                    <div key={key} style={{ padding: "12px", borderRadius: 12, background: isSubbed ? "linear-gradient(160deg, #1A1A1A, #3A3A3A)" : "#F9F9F7", border: isSubbed ? "none" : "1px solid #E4E2DA", marginBottom: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                        {isSubbed && <Crown size={14} color="#FFFFFF" />}
                        <span style={{ color: isSubbed ? "#FFFFFF" : "#2B2018", fontWeight: 700, fontSize: 13 }}>iBuddie {m.label}</span>
                      </div>
                      {isSubbed ? (
                        <>
                          <div style={{ color: "#EDEDE9", fontSize: 11 }}>Pro active · auto-renews monthly</div>
                          <div
                            onClick={() => cancelBusy !== key && handleCancelSubscription(key)}
                            style={{ color: "#B0AAA0", fontSize: 10.5, marginTop: 6, cursor: cancelBusy === key ? "default" : "pointer", textDecoration: "underline" }}
                          >
                            {cancelBusy === key ? "Cancelling…" : "Cancel auto-renewal"}
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ color: "#8C7D6B", fontSize: 11, marginBottom: 8 }}>{usageCounts[key]}/{m.freeLimit} free doubts used {periodLabel}</div>
                          <div
                            onClick={() => { setSettingsOpen(false); setUpgradeModel(key); setUpgradeOpen(true); }}
                            style={{ background: ACCENT, color: "#fff", textAlign: "center", borderRadius: 8, padding: "7px 0", fontWeight: 700, fontSize: 11.5, cursor: "pointer" }}
                          >
                            Upgrade — {m.priceDisplay}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                <div style={{ padding: "10px 0", borderTop: "1px solid #E4E2DA" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: "#2B2018" }}>Dark sidebar theme</div>
                    <div
                      onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
                      style={{
                        width: 40, height: 22, borderRadius: 999, cursor: "pointer",
                        background: theme === "dark" ? GREEN : "#E4E2DA",
                        position: "relative", transition: "background 0.15s ease",
                      }}
                    >
                      <div style={{
                        position: "absolute", top: 2, left: theme === "dark" ? 20 : 2,
                        width: 18, height: 18, borderRadius: "50%", background: "#FFFFFF",
                        transition: "left 0.15s ease",
                      }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#8C7D6B", marginTop: 4 }}>
                    Switches the left navigation to a dark look. More of the app will follow in a future update.
                  </div>
                </div>
                <div style={{ padding: "10px 0", borderTop: "1px solid #E4E2DA" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: "#2B2018" }}>"Hey Darling" wake word</div>
                    <div
                      onClick={() => setWakeWordEnabled((prev) => !prev)}
                      style={{
                        width: 40, height: 22, borderRadius: 999, cursor: "pointer",
                        background: wakeWordEnabled ? GREEN : "#E4E2DA",
                        position: "relative", transition: "background 0.15s ease",
                      }}
                    >
                      <div style={{
                        position: "absolute", top: 2, left: wakeWordEnabled ? 20 : 2,
                        width: 18, height: 18, borderRadius: "50%", background: "#FFFFFF",
                        transition: "left 0.15s ease",
                      }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#8C7D6B", marginTop: 4 }}>
                    Keeps the mic listening in the background so saying "Hey Darling" opens a voice call automatically. Only works while this tab is open and focused.
                  </div>
                </div>
                <div
                  onClick={async () => {
                    localStorage.removeItem("ibuddie_messages");
                    if (user?.uid) {
                      try {
                        const snap = await getDocs(collection(db, "users", user.uid, "conversations"));
                        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
                      } catch (e) {
                        console.error("Failed to clear conversations from Firestore:", e);
                      }
                    }
                    setMessages([]);
                    setConversations([]);
                    setSettingsOpen(false);
                  }}
                  style={{ padding: "10px 0", fontSize: 13.5, fontWeight: 600, color: "#2B2018", cursor: "pointer", borderTop: "1px solid #E4E2DA" }}
                >
                  Clear all chat history
                </div>
                <div
                  onClick={() => { setSettingsOpen(false); onLogout && onLogout(); }}
                  style={{ padding: "10px 0", fontSize: 13.5, fontWeight: 600, color: "#B23B3B", cursor: "pointer", borderTop: "1px solid #E4E2DA" }}
                >
                  Logout
                </div>
                <div
                  onClick={() => setSettingsOpen(false)}
                  style={{ marginTop: 12, textAlign: "center", fontSize: 13, color: "#8C7D6B", cursor: "pointer" }}
                >
                  Close
                </div>
              </div>
            </div>
          )}

          {/* Guest limit prompt — shown once a guest's free Doubt Desk questions are gone.
              Not dismissable by clicking away: signing in is the only way on from here. */}
          {guestLimitOpen && isGuest && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }}>
              <div style={{ background: "#FFFFFF", borderRadius: 18, padding: 26, width: 360 }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: "#2B2018", marginBottom: 6 }}>{GUEST_LIMIT_TITLE}</div>
                <div style={{ fontSize: 13.5, color: "#8C7D6B", marginBottom: 20 }}>{GUEST_LIMIT_SUBTITLE}</div>

                <button
                  onClick={handleGuestGoogleSignIn}
                  disabled={guestGoogleBusy}
                  style={{
                    width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
                    padding: "12px 0", borderRadius: 12, border: "1px solid #E4E2DA", background: "#FFFFFF",
                    fontWeight: 600, fontSize: 14, color: "#2B2018", cursor: guestGoogleBusy ? "default" : "pointer", marginBottom: 10,
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 01-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.88 2.7-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.84.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.98v2.33A9 9 0 009 18z"/><path fill="#FBBC05" d="M3.95 10.7A5.4 5.4 0 013.68 9c0-.59.1-1.17.27-1.7V4.97H.98A9 9 0 000 9c0 1.45.35 2.83.98 4.03l2.97-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 00.98 4.97l2.97 2.33C4.66 5.17 6.65 3.58 9 3.58z"/></svg>
                  {guestGoogleBusy ? "Signing in…" : "Continue with Google"}
                </button>

                <button
                  onClick={() => onExitGuest && onExitGuest()}
                  disabled={guestGoogleBusy}
                  style={{
                    width: "100%", padding: "12px 0", borderRadius: 12, border: "none",
                    background: ACCENT, color: "#fff", fontWeight: 600, fontSize: 14,
                    cursor: guestGoogleBusy ? "default" : "pointer",
                  }}
                >
                  Continue with Email
                </button>

                {guestLimitError && (
                  <div style={{ color: "#B23B3B", fontSize: 12.5, marginTop: 12, textAlign: "center" }}>{guestLimitError}</div>
                )}
              </div>
            </div>
          )}

          {/* Upgrade modal */}
          {upgradeOpen && upgradeModel && (
            <div
              onClick={() => !upgradeBusy && setUpgradeOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
            >
              <div onClick={(e) => e.stopPropagation()} style={{ background: "#FFFFFF", borderRadius: 18, padding: 26, width: 360 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <Crown size={20} color={ACCENT} />
                  <div style={{ fontSize: 17, fontWeight: 700, color: "#2B2018" }}>Upgrade to {MODELS[upgradeModel].label} Pro</div>
                </div>
                <div style={{ fontSize: 13, color: "#8C7D6B", marginBottom: 18 }}>
                  {`You've used all ${MODELS[upgradeModel].freeLimit} free ${MODELS[upgradeModel].label} doubts for ${MODELS[upgradeModel].period === "month" ? "this month" : "today"}. Upgrade for unlimited ${MODELS[upgradeModel].label} access.`}
                </div>
                {[`Unlimited ${MODELS[upgradeModel].label} doubts, every day`, "Priority response speed", "AI Study Plan (coming soon)", "Detailed analytics (coming soon)"].map((f) => (
                  <div key={f} style={{ fontSize: 13.5, color: "#2B2018", marginBottom: 8, display: "flex", gap: 8 }}>
                    <span style={{ color: GREEN, fontWeight: 700 }}>✓</span> {f}
                  </div>
                ))}
                <div style={{ fontSize: 22, fontWeight: 800, color: "#2B2018", marginTop: 14, marginBottom: 2 }}>{MODELS[upgradeModel].priceDisplay}</div>
                <div style={{ fontSize: 11.5, color: "#8C7D6B", marginBottom: 18 }}>Unlimited {MODELS[upgradeModel].label} doubts. Auto-renews monthly — cancel anytime, no lock-in.</div>
                <button
                  onClick={handleUpgrade}
                  disabled={upgradeBusy}
                  style={{
                    width: "100%", padding: "13px 0", borderRadius: 12, border: "none",
                    background: upgradeBusy ? "#E4E2DA" : ACCENT, color: upgradeBusy ? "#8C7D6B" : "#fff",
                    fontWeight: 700, fontSize: 14.5, cursor: upgradeBusy ? "default" : "pointer",
                  }}
                >
                  {upgradeBusy ? "Processing…" : `Subscribe for ${MODELS[upgradeModel].priceDisplay.split("/")[0]}/month`}
                </button>
                <div
                  onClick={() => !upgradeBusy && setUpgradeOpen(false)}
                  style={{ marginTop: 12, textAlign: "center", fontSize: 13, color: "#8C7D6B", cursor: upgradeBusy ? "default" : "pointer" }}
                >
                  Maybe later
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {studySession.status === "active" && view !== "studywithme" && (
        <div
          onClick={() => setView("studywithme")}
          style={{
            position: "fixed", bottom: 24, left: 24, zIndex: 50,
            display: "flex", alignItems: "center", gap: 8,
            padding: "9px 16px", borderRadius: 999,
            background: ACCENT, color: "#fff", fontSize: 12.5, fontWeight: 700,
            boxShadow: "0 4px 14px rgba(0,0,0,0.18)", cursor: "pointer",
          }}
        >
          <Timer size={14} /> {formatStudyTimer(studySession.secondsLeft)} · Back to session
        </div>
      )}
      <AvatarWidget
        isSpeaking={speakingIndex !== null}
        isLoading={loadingIndex !== null}
        analyserRef={analyserRef}
      />
      <VoiceCallModal
        open={voiceCallOpen || vivaCallOpen}
        onClose={() => { setVoiceCallOpen(false); setVivaCallOpen(false); }}
        voiceLang={voiceLang}
        subject={subject}
        exam={exam}
        subjectLabel={currentSubject.label}
        activeModel={MODEL_ORDER.find((key) => subscriptions[key]?.active) || selectedModel}
        mode={vivaCallOpen ? "viva" : "chat"}
        vivaSubjectLabel={SUBJECTS.find((s) => s.id === vivaSetup.subjectId)?.label || "General Science"}
        vivaTopic={vivaSetup.topic}
        vivaPurpose={vivaSetup.purpose}
      />
    </div>
  );
}