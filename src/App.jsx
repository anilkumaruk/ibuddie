import { useState, useRef, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Atom, FlaskConical, Dna, Calculator, LayoutGrid,
  ChevronDown, ChevronLeft, Copy, Check,
  History,
  Timer, CheckCircle2, XCircle, Flame, Award, Sparkles, Zap,
  Volume2, VolumeX, Loader2, Shapes,
} from "lucide-react";
import { doc, getDoc, setDoc, updateDoc, increment, collection, addDoc, deleteDoc, query, orderBy, limit, getDocs } from "firebase/firestore";
import { db, signInWithGooglePopup } from "./Login.jsx";
import { useOnline } from "./useOnline.js";

const OFFLINE_BAR = 22; // height of the "You're offline" bar; the app moves down by this much
import { authHeaders } from "./apiAuth.js";
import {
  GUEST_FREE_QUESTIONS, GUEST_LIMIT_TITLE, GUEST_LIMIT_SUBTITLE, GUEST_REMAINING_HEADER,
} from "../lib/guestQuota.js";
import { STORED_PYQ_PAPERS } from "./data/pyqPapers.js";
import { realQuestionsFor } from "./data/pyqChapters.js";
import { setLabel, setsFor } from "../lib/pyqQuestions.js";
import { FORMULA_BANK } from "./data/formulaBank.js";
import { PUC_SYLLABUS } from "./data/pucSyllabus.js";
import AvatarWidget from "./AvatarWidget.jsx";
import VoiceCallModal from "./VoiceCallModal.jsx";
import ProfileSetup from "./ProfileSetup.jsx";
import AiLecture from "./AiLecture.jsx";
import CollegeHub from "./CollegeHub.jsx";
import Tricks from "./Tricks.jsx";
import { callCollege } from "./collegeApi.js";
import { NoticeBanner, NoticeBell, useNotices } from "./NoticeBanner.jsx";
import HomePoster from "./HomePoster.jsx";
import { usePoster } from "./usePoster.js";
import ReportProblem from "./ReportProblem.jsx";
import SettingsPage from "./SettingsPage.jsx";
import { PlansModal, SeasonCard } from "./PlanCards.jsx";
import { useSeasonPass, buySeasonPass, syncSeasonPass } from "./seasonPass.js";
import { maybeStartTrial } from "./trial.js";
import { IS_ANDROID_APP } from "./appMode.js";
import { Wordmark, BrandIcon } from "./brand.jsx";
import usePlans from "./usePlans.js";
import { useBreakpoint, useVisualViewport, useMinWidth } from "./useBreakpoint.js";
import { NAV, HUB_VIEWS, itemLabel, TAB_BAR_HEIGHT } from "./nav.js";
import Sidebar from "./shell/Sidebar.jsx";
import { Rail, RailPane } from "./shell/Rail.jsx";
import { TabBar, HistorySheet } from "./shell/TabBar.jsx";
import Hub from "./shell/Hub.jsx";
import Composer, { ModelPill } from "./ui/Composer.jsx";
import { Segmented, Chip, Tag, BottomSheet, Button } from "./ui/kit.jsx";
import DoubtHome from "./doubt/DoubtHome.jsx";
import GeniusCard from "./doubt/GeniusCard.jsx";
import AnswerText from "./doubt/AnswerText.jsx";
import ContextPanel from "./doubt/ContextPanel.jsx";
import MockTest from "./practice/MockTest.jsx";
import { examPattern, scoreTest } from "../lib/examPatterns.js";
import PyqBank from "./practice/PyqBank.jsx";
import VoiceViva from "./practice/VoiceViva.jsx";
import RankPredictor from "./practice/RankPredictor.jsx";
import BattlePage from "./battle/BattlePage.jsx";
import StudyWithMe from "./lectures/StudyWithMe.jsx";
import ImportantTopics from "./topics/ImportantTopics.jsx";
import FormulaBank from "./topics/FormulaBank.jsx";
import Revision from "./topics/Revision.jsx";
import StudyPlan from "./me/StudyPlan.jsx";
import { activePlanId, activeSubscription, collegePlan as collegePlanOf, featureLimit, planById, planForMore, allowanceText, LIMIT_FEATURES, SUBSCRIPTION_KEYS } from "../lib/plans.js";
import { MODES, SELECTABLE_MODES, PERIOD_WORD, useUsage, readRefusal, RATE_MESSAGE, shrinkImage } from "./useUsage.js";
import { MAX_QUESTION_CHARS } from "../lib/usage.js";
import { T } from "./theme.js";
import { useBackToClose } from "./useBackToClose.js";
import { CountUp, Skeleton, confetti } from "./ui/fx.jsx";
import { Pop3D } from "./ui/depth.jsx";
import Scene3D from "./ui/Scene3D.jsx";
import FocusMode from "./focus/FocusMode.jsx";

// Doubt Desk memory: how much of the current chat goes with each question.
const HISTORY_TURNS = 20; // messages (10 questions + 10 answers), same as HISTORY_TURNS in lib/ai/models.js
const HISTORY_CHARS = 1500; // per message; long answers are cut, the start carries the gist
const BUSY_REPLY = "iBuddie is busy, try again in a moment.";

const SUBJECTS = [
  { id: "general", label: "General", color: T.gold, icon: LayoutGrid },
  { id: "physics", label: "Physics", color: T.gold, icon: Atom },
  { id: "chemistry", label: "Chemistry", color: T.gold, icon: FlaskConical },
  { id: "biology", label: "Biology", color: T.gold, icon: Dna },
  { id: "math", label: "Mathematics", color: T.gold, icon: Calculator },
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
  { id: "first_battle_win", label: "First Battle Win", emoji: "⚔️", check: (s) => s.battleWins >= 1 },
  { id: "battle_wins_10", label: "10 Battle Wins", emoji: "🏅", check: (s) => s.battleWins >= 10 },
];
const ACCENT = T.ink; // landing page's "ink" // landing page's checkmark green

// Original PDF papers (exactly as printed) live in the content bank's R2 (lib/pyqPdfs.js). The
// catalog of years, set codes and languages comes from /api/public?what=pyqPdfs; a paper opens
// through /api/public?what=pyqPdf, which redirects to a short-lived signed link.
const pyqPdfUrl = (exam, year, code, lang) =>
  `/api/public?what=pyqPdf&exam=${encodeURIComponent(exam)}&year=${encodeURIComponent(year)}&code=${encodeURIComponent(code)}&lang=${encodeURIComponent(lang)}`;

// The URL is the source of truth for which module is open. Every `view` value already used
// throughout this file (see NAV in src/nav.js and the `view === "..."` render blocks below) maps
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
  chaptertest: "/chapter-tests",
  topics: "/important-topics",
  pyq: "/pyq-bank",
  studyplan: "/study-plan",
  formulas: "/formula-bank",
  tricks: "/tricks",
  rankpredictor: "/rank-predictor",
  battle: "/battle", // shared battle links land here as /battle?code=CODE
  revision: "/revision-reminders",
  college: "/my-college", // class invite links land here as /my-college?join=CODE
  // Tab hubs (mobile landing pages for each bottom tab; reachable on every screen size)
  practice: "/practice",
  lectures: "/lectures",
  topicshub: "/topics",
  me: "/me",
};
// Firestore data each page needs beyond what every page loads (profile + chat history).
// Fetched the first time one of these pages opens instead of on every app start.
const VIEW_DATA = {
  practice: ["mockTests"],
  mocktest: ["mockTests"],
  chaptertest: ["mockTests"],
  studyplan: ["mockTests", "studyPlan", "topicReviews"],
  revision: ["mockTests", "topicReviews"],
  topicshub: ["mockTests", "topicReviews"],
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

// Student preferences kept on this device (set from Settings). Falls back when the stored
// value is missing or no longer one of the allowed options.
function readPref(key, fallback, allowed) {
  try {
    const v = localStorage.getItem(key);
    if (v == null) return fallback;
    const parsed = typeof fallback === "number" ? Number(v) : v;
    return !allowed || allowed.includes(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}
function writePref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // storage blocked — the preference just isn't remembered
  }
}
const STUDY_MINUTES = [15, 30, 45, 60];

export default function App({ user: authUser, onLogout, onExitGuest, onNameChange }) {
  const isGuest = !!authUser?.isGuest;
  // Not signed in at all (main.jsx shows the home page with a login popup): no profile to show.
  const isVisitor = !!authUser?.isVisitor;
  // A guest session is deliberately throwaway: nothing is written to, or read from, their
  // Firestore profile. Every persistence path in this file is already keyed off
  // `user?.uid`, so withholding the uid from guests switches all of it off at once —
  // without touching a single rule that applies to signed-in users.
  const user = isGuest ? { ...authUser, uid: null } : authUser;

  const [subject, setSubject] = useState(() => readPref("ibuddie_subject", "general", SUBJECTS.map((s) => s.id)));
  const [exam, setExam] = useState(() => readPref("ibuddie_exam", "NEET", EXAMS));
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (typeof window !== "undefined" ? window.innerWidth <= 768 : false));
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState(null);
  // ?collegecode=ABCD2345 (the link a college shares) — kept through sign-in, then Settings
  // opens on the college code box with it filled in. Not in the Android app (no unlocking there).
  const [collegeCode, setCollegeCode] = useState(() => {
    if (IS_ANDROID_APP) return "";
    try {
      const url = new URL(window.location.href);
      const fromUrl = url.searchParams.get("collegecode");
      if (fromUrl) {
        url.searchParams.delete("collegecode");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
        sessionStorage.setItem("ibuddie-college-code", fromUrl.slice(0, 16));
      }
      return sessionStorage.getItem("ibuddie-college-code") || "";
    } catch {
      return "";
    }
  });
  const [reportOpen, setReportOpen] = useState(null); // null | "new" | "mine"
  const [supportUnread, setSupportUnread] = useState(false); // set by the admin panel when the team replies
  const notices = useNotices(exam);
  // The home poster (admin panel → Home poster) shows until the first chat starts.
  const [poster, posterDone] = usePoster();
  const chatStarted = messages.some((m) => m.role === "user");
  useEffect(() => {
    if (chatStarted && poster) posterDone(poster.id);
  }, [chatStarted, poster]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const [voiceLang, setVoiceLang] = useState(() => readPref("ibuddie_voice_lang", "en-IN", ["en-IN", "kn-IN"])); // language for voice input
  const [speakingIndex, setSpeakingIndex] = useState(null); // index of the assistant message currently reading aloud (loading OR playing)
  const [loadingIndex, setLoadingIndex] = useState(null); // index of the message whose Sarvam audio is still being generated (before playback actually starts)
  const [attachedImage, setAttachedImage] = useState(null); // { mediaType, data, previewUrl }
  const [conversations, setConversations] = useState([]); // loaded from Firestore once the user is known — see loadConversations effect
  const [selectedModel, setSelectedModel] = useState("spark"); // a MODES key: "spark" | "mind"
  const [copiedIndex, setCopiedIndex] = useState(null); // index of the message whose Copy button was just clicked
  const [historySearchQuery, setHistorySearchQuery] = useState("");
  const [copiedCodeKey, setCopiedCodeKey] = useState(null); // "messageIndex-segmentIndex" of the code block just copied
  const [subscriptions, setSubscriptions] = useState({});
  const plans = usePlans();
  const seasonSale = useSeasonPass(); // null unless the Exam Season Pass is on sale
  const [seasonBusy, setSeasonBusy] = useState(false);
  const [trialWelcome, setTrialWelcome] = useState(null); // { planId, expiresAt } right after a new account's trial starts
  const currentPlan = planById(plans, activePlanId(subscriptions));
  const isPaidPlan = currentPlan.id !== "free";
  // Email: the server sends the welcome email once, and a receipt when a plan starts or renews
  // (it checks the payment with Razorpay itself). Runs after sign-in and when the plan changes.
  const activeSubId = activeSubscription(subscriptions)?.subscriptionId || "";
  useEffect(() => {
    if (!user?.uid || isGuest) return;
    const t = setTimeout(async () => {
      fetch("/api/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ action: "sync" }),
      }).catch(() => {});
    }, activeSubId ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [user?.uid, isGuest, activeSubId]);
  // AI allowance as the server counts it (lib/usage.js) — display only; /api enforces it.
  const { usage, refresh: refreshUsage, spend } = useUsage(Boolean(authUser), authUser?.uid);
  const meterFor = (feature) => usage?.features?.[feature] || null;
  // What a request for `feature` spends. Until the content bank (phase 4), a plan with no live
  // mock / study plan allowance pays for one with a Spark doubt.
  const chargeOf = (feature) =>
    usage?.charges?.[feature] || ((feature === "mockTestLive" || feature === "studyPlan") && featureLimit(currentPlan, feature) === 0 ? "fastDoubt" : feature);
  // Guest allowance. The server (api/ask.js + api/guest-quota.js) is the authority; this is
  // only so the prompt appears instantly instead of after a wasted round trip. It's seeded
  // optimistically and then corrected by the X-Guest-Remaining header on every answer.
  // (Declared before usageCardFor, which reads guestRemaining while rendering.)
  const [guestRemaining, setGuestRemaining] = useState(GUEST_FREE_QUESTIONS);
  const [guestLimitOpen, setGuestLimitOpen] = useState(false);
  const [guestGoogleBusy, setGuestGoogleBusy] = useState(false);
  const [guestLimitError, setGuestLimitError] = useState("");
  const remainingOf = (feature) => {
    const m = meterFor(feature);
    return m ? m.remaining : featureLimit(currentPlan, feature);
  };
  // { remaining, limit, modelLabel, periodWord } for the usage cards on the Doubt Desk.
  const usageCardFor = (modeKey) => {
    const mode = MODES[modeKey] || MODES.spark;
    if (isGuest && !isVisitor) return { remaining: guestRemaining, limit: GUEST_FREE_QUESTIONS, modelLabel: "free", periodWord: "" };
    if (!mode.feature) return { remaining: Infinity, limit: Infinity, modelLabel: mode.label, periodWord: "" };
    const m = meterFor(mode.feature);
    const limit = m ? m.limit : featureLimit(currentPlan, mode.feature);
    return { remaining: m ? m.remaining : limit, limit, modelLabel: mode.label, periodWord: PERIOD_WORD[LIMIT_FEATURES[mode.feature].period] };
  };
  // The ask box's mode menu (Spark / Mind). Mind is locked on plans without it.
  const modeOptions = SELECTABLE_MODES.map((key) => {
    const mode = MODES[key];
    if (!mode.feature) return { key, label: mode.label, note: "Unlimited · runs on iBuddie's own server" };
    const card = usageCardFor(key);
    if ((isGuest && key !== "spark") || card.limit === 0) {
      const at = planForMore(plans, mode.feature, 0);
      return { key, label: mode.label, note: `Included from ${at?.name || "a paid plan"}`, locked: true };
    }
    return { key, label: mode.label, note: `${card.remaining}/${card.limit} left ${card.periodWord}`.trim() };
  });
  function selectMode(key) {
    const option = modeOptions.find((o) => o.key === key);
    if (option?.locked) showLimitReached(MODES[key].feature);
    else setSelectedModel(key);
  }
  // "2/3 Spark doubts left today · 8/10 Mind doubts left this month" for Settings.
  const usageLine = SELECTABLE_MODES.filter((k) => MODES[k].feature)
    .map((k) => ({ k, card: usageCardFor(k) }))
    .filter(({ card }) => card.limit > 0)
    .map(({ k, card }) => `${card.remaining}/${card.limit} ${MODES[k].short} doubts left ${card.periodWord}`.trim())
    .join(" · ");
  const [streakData, setStreakData] = useState({ current: 0, longest: 0, lastActiveDate: null });
  const [xp, setXp] = useState(0);
  const [badges, setBadges] = useState([]); // array of earned badge ids
  const [newBadgeToast, setNewBadgeToast] = useState(null); // badge just earned, shown briefly
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [drawing, setDrawing] = useState(false); // a study diagram is being made
  const [upgradeReason, setUpgradeReason] = useState(""); // why the plans screen opened, shown at its top
  const [upgradeBusy, setUpgradeBusy] = useState(null); // plan id whose checkout is starting
  const [cancelBusy, setCancelBusy] = useState(false); // a cancel-auto-renewal request is in flight
  // `view` used to be its own useState — it's now derived from the URL (see VIEW_TO_PATH /
  // SEGMENT_TO_VIEW above) so the browser's address bar, Back/Forward, and refresh all stay in
  // sync with which module is open. Only the first path segment is matched, so "/" and any
  // unrecognized path both fall back to "doubt" (the existing default/home module), and a
  // future deep path like "/ai-lecture/physics/laws-of-motion" already resolves to "ailecture".
  // Every other read of `view` in this file (nav highlighting, the header label, the
  // per-module render blocks) is unchanged — this is a drop-in replacement for the old
  // useState pair, not a restructure of how modules are rendered.
  const location = useLocation();
  const navigate = useNavigate();
  const view = SEGMENT_TO_VIEW[location.pathname.split("/")[1] || ""] ?? "doubt";
  function setView(key) {
    const path = VIEW_TO_PATH[key];
    if (!path || path === location.pathname) return;
    navigate(path);
  }

  // Navigation shell (REDESIGN_SPEC.md §2–3). bp picks the shell: bottom tabs on mobile, an
  // icon rail + list pane on tablet, the grouped sidebar on laptop.
  const bp = useBreakpoint();
  const online = useOnline();
  const viewport = useVisualViewport();
  const wideDesk = useMinWidth(1280); // Doubt Desk context panel (REDESIGN_SPEC.md §7)
  const keyboardUp = bp === "mobile" && viewport.keyboardOpen; // shrink above the keyboard, hide the tab bar
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readPref("ibuddie_sidebar_collapsed", "0", ["0", "1"]) === "1");
  useEffect(() => writePref("ibuddie_sidebar_collapsed", sidebarCollapsed ? "1" : "0"), [sidebarCollapsed]);
  const [paneGroup, setPaneGroup] = useState(null); // tablet list pane: a NAV group key, or null
  const [historyOpen, setHistoryOpen] = useState(false); // mobile chat-history sheet
  useEffect(() => {
    if (bp === "mobile") setPaneGroup(null);
    else setHistoryOpen(false);
  }, [bp]);
  // The phone's Back button closes these popups instead of leaving the page (Settings does its own).
  useBackToClose(upgradeOpen, () => setUpgradeOpen(false));
  useBackToClose(achievementsOpen, () => setAchievementsOpen(false));
  useBackToClose(historyOpen, () => setHistoryOpen(false));
  useBackToClose(!!reportOpen, () => setReportOpen(null));
  // Confetti for a new badge or a longer streak.
  useEffect(() => { if (newBadgeToast) confetti(); }, [newBadgeToast]);

  // Every nav surface calls this with a NAV item key (a page, or an action like "plans").
  function goTo(key) {
    if (key === "history") {
      if (bp === "mobile") setHistoryOpen(true);
      else if (bp === "tablet" || sidebarCollapsed) setPaneGroup("ask");
      return;
    }
    if (key === "plans") return openPlans();
    if (key === "settings") return setSettingsOpen(true);
    if (key === "report") return setReportOpen("new");
    if (key === "reports") return setReportOpen("mine");
    if (key === "pyq") { setPyqStep("browse"); setPyqSetNumber(""); setPyqBrowseMode("questions"); }
    setView(key);
  }
  function onTab(groupKey) {
    const group = NAV.find((g) => g.key === groupKey);
    setView(group.hub || "doubt");
  }
  function onRailGroup(groupKey) {
    setPaneGroup((open) => (open === groupKey ? null : groupKey));
  }
  const historyProps = {
    conversations,
    subjects: SUBJECTS,
    query: historySearchQuery,
    onQuery: setHistorySearchQuery,
    onOpen: (conv) => {
      openConversation(conv);
      setView("doubt");
      setHistorySearchQuery("");
      setHistoryOpen(false);
      if (bp === "tablet") setPaneGroup(null);
    },
  };
  const [trickSeed, setTrickSeed] = useState(null); // { text, n } — question handed from Doubt Desk to Tricks
  const [collegeInvites, setCollegeInvites] = useState(0); // pending class invites from a teacher — shows a dot on My College
  // The test being set up or taken: a Daily Mock (full syllabus) or a Chapter Test (kind
  // "chapter"), timed and marked like the real exam (lib/examPatterns.js).
  const [mockTest, setMockTest] = useState({
    status: "setup", // "setup" | "loading" | "active" | "results"
    kind: "daily", exam: null, chapter: null, puc: null,
    count: 10, questions: [], currentIndex: 0, answers: {}, timeLeft: 0, score: 0,
  });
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
  const [pyqPdfCatalog, setPyqPdfCatalog] = useState(null); // { NEET: { "2025": { note?, sets: { "45": { label, langs } } } } }
  useEffect(() => {
    if (pyqBrowseMode !== "pdf" || pyqPdfCatalog) return;
    fetch("/api/public?what=pyqPdfs")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setPyqPdfCatalog(d.exams || {}))
      .catch(() => setPyqPdfCatalog({}));
  }, [pyqBrowseMode, pyqPdfCatalog]);
  // Real papers transcribed into the content bank (lib/pyqQuestions.js), for "By year".
  const [pyqQCatalog, setPyqQCatalog] = useState(null);
  useEffect(() => {
    if (pyqBrowseMode !== "questions" || pyqStep !== "years" || pyqQCatalog) return;
    fetch("/api/public?what=pyqPapers")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setPyqQCatalog(d.exams ? d : { exams: {} }))
      .catch(() => setPyqQCatalog({ exams: {} }));
  }, [pyqBrowseMode, pyqStep, pyqQCatalog]);
  // Sets with real questions for this exam year and subject: { code: label }, bundled ones included.
  const pyqPaperSets = (year) => {
    const prefix = `${exam}_${year}_${currentSubject.label}_`;
    const bundled = Object.keys(STORED_PYQ_PAPERS).filter((k) => k.startsWith(prefix) && STORED_PYQ_PAPERS[k]?.length).map((k) => k.slice(prefix.length));
    return { ...Object.fromEntries(bundled.map((c) => [c, setLabel(c)])), ...setsFor(pyqQCatalog, exam, String(year), currentSubject.label) };
  };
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
  const [pucYear, setPucYear] = useState(() => readPref("ibuddie_puc_year", "2nd", ["1st", "2nd"])); // "1st" | "2nd"
  const [studyMinutes, setStudyMinutes] = useState(() => readPref("ibuddie_study_minutes", 30, STUDY_MINUTES)); // default focus-session length
  const [studySession, setStudySession] = useState({
    status: "setup", // "setup" | "active" | "complete"
    durationMinutes: studyMinutes,
    subjectId: "physics",
    topic: "",
    secondsLeft: 0,
    paused: false,
  });
  const [vivaCallOpen, setVivaCallOpen] = useState(false);
  const [vivaSetup, setVivaSetup] = useState({ subjectId: "physics", topic: "", purpose: "neet" });
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null); // same upload, but opens the camera on phones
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

  useEffect(() => writePref("ibuddie_exam", exam), [exam]);
  useEffect(() => writePref("ibuddie_subject", subject), [subject]);
  useEffect(() => writePref("ibuddie_voice_lang", voiceLang), [voiceLang]);
  useEffect(() => writePref("ibuddie_puc_year", pucYear), [pucYear]);

  // Class / exam / college, asked once after sign-up (ProfileSetup) and kept on
  // users/{uid}.profile so every device uses the same ones.
  const [profileSetupOpen, setProfileSetupOpen] = useState(false);
  const [collegeName, setCollegeName] = useState("");
  const profileLoadedRef = useRef(false);
  function applyProfile(p) {
    if (["1st", "2nd"].includes(p?.pucYear)) setPucYear(p.pucYear);
    if (EXAMS.includes(p?.exam)) setExam(p.exam);
    setCollegeName(typeof p?.college === "string" ? p.college : "");
    profileLoadedRef.current = true;
  }
  async function saveProfile(p, newName) {
    applyProfile(p);
    if (newName) onNameChange?.(newName);
    setProfileSetupOpen(false);
    if (user?.uid) {
      await setDoc(doc(db, "users", user.uid), { profile: { ...p, at: Date.now() } }, { merge: true }).catch((e) =>
        console.error("Failed to save profile:", e)
      );
    }
  }
  // Later changes (Settings, the exam tabs) follow the student to their other devices.
  useEffect(() => {
    if (!user?.uid || !profileLoadedRef.current) return;
    const t = setTimeout(() => {
      setDoc(doc(db, "users", user.uid), { profile: { pucYear, exam } }, { merge: true }).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [user?.uid, pucYear, exam]);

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
          const archived = { id: Number(localStorage.getItem("ibuddie_chat_id")) || Date.now(), title, messages: prevMessages, subject: prevMessages[0]?.subject || "general", ts: Date.now() };
          setConversations((prev) => [archived, ...prev.filter((c) => c.id !== archived.id)].slice(0, 30));
          if (user?.uid) {
            setDoc(doc(db, "users", user.uid, "conversations", String(archived.id)), archived).catch((e) =>
              console.error("Failed to save leftover session to Firestore:", e)
            );
          }
        }
        localStorage.removeItem("ibuddie_messages");
      }
      localStorage.removeItem("ibuddie_chat_id");
    } catch {
      // ignore malformed/missing storage
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load (or create) this user's profile + subscriptions from Firestore. (AI allowances come
  // from /api/usage — see useUsage.)
  // Opened from a college's join link: show the college code box once the student is signed in.
  useEffect(() => {
    if (!user?.uid || isGuest || !collegeCode) return;
    setSettingsSection("billing");
    setSettingsOpen(true);
  }, [user?.uid, isGuest, collegeCode]);

  useEffect(() => {
    if (!user?.uid) return;
    callCollege("me")
      .then((d) => setCollegeInvites(d.invites || 0))
      .catch(() => {}); // college features are optional — never block the student app on them
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    const defaultSubs = {};

    async function loadUsage() {
      const ref = doc(db, "users", user.uid);
      const snap = await getDoc(ref);
      const defaultStreak = { current: 0, longest: 0, lastActiveDate: null };

      if (!snap.exists()) {
        await setDoc(ref, {
          subscriptions: defaultSubs,
          streak: defaultStreak, xp: 0, badges: [], totalDoubtsAsked: 0, totalTestsCompleted: 0, hasPerfectScore: false,
        });
        setSubscriptions(defaultSubs);
        setStreakData(defaultStreak);
        setXp(0);
        setBadges([]);
        setProfileSetupOpen(true);
        return;
      }

      const data = snap.data();
      setSupportUnread(Boolean(data.supportUnread));
      if (data.profile?.pucYear && data.profile?.exam) applyProfile(data.profile);
      else setProfileSetupOpen(true);
      let subs = { ...defaultSubs, ...(data.subscriptions || {}) };

      // Drop any subscription that's expired (plans, and the older per-model ones)
      let subsChanged = false;
      for (const key of SUBSCRIPTION_KEYS) {
        if (subs[key]?.active && subs[key]?.expiresAt && Date.now() > subs[key].expiresAt) {
          subs[key] = { active: false, expiresAt: 0 };
          subsChanged = true;
        }
      }
      if (subsChanged) {
        await setDoc(ref, { subscriptions: subs }, { merge: true });
      }

      // AI allowances are counted on the server now (aiUsage/{uid}, see lib/usage.js). The old
      // counts / lastResetDate fields are left as they are: /api/usage reads today's values
      // once to carry them over.
      const update = {};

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

      setSubscriptions(subs);
      // A brand-new account's first login: the server starts the free trial if it's switched
      // on in Admin and this email/phone and device never had one (src/trial.js).
      if (!subs.trial) maybeStartTrial().then((t) => {
        if (!t) return;
        setSubscriptions((prev) => ({ ...prev, trial: { active: true, planId: t.planId, expiresAt: t.expiresAt, source: "trial" } }));
        refreshUsage();
        setTrialWelcome(t);
      });
      // A Season Pass checkout that closed before it was confirmed: the server checks it.
      if (!IS_ANDROID_APP) syncSeasonPass().then(async (granted) => {
        if (!granted) return;
        const fresh = await getDoc(ref);
        if (fresh.exists()) setSubscriptions((prev) => ({ ...prev, season: fresh.data().subscriptions?.season }));
      });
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
        const q = query(collection(db, "users", user.uid, "conversations"), orderBy("ts", "desc"), limit(60));
        const snap = await getDocs(q);
        setConversations(snap.docs.map((d) => d.data()));
      } catch (e) {
        console.error("Failed to load conversations from Firestore:", e);
      }
    }
    migrateThenLoadConversations();
  }, [user?.uid]);

  // Coming back to the app (e.g. after chatting on the phone) picks up chats saved from other
  // devices. At most once every 5 minutes, to stay well inside Firestore's free daily reads.
  useEffect(() => {
    if (!user?.uid) return;
    let last = Date.now();
    async function refresh() {
      if (document.visibilityState !== "visible" || Date.now() - last < 5 * 60 * 1000) return;
      last = Date.now();
      try {
        const snap = await getDocs(query(collection(db, "users", user.uid, "conversations"), orderBy("ts", "desc"), limit(30)));
        const fresh = snap.docs.map((d) => d.data());
        setConversations((prev) => {
          const ids = new Set(fresh.map((c) => c.id));
          return [...fresh, ...prev.filter((c) => !ids.has(c.id))].sort((a, b) => b.ts - a.ts).slice(0, 60);
        });
      } catch (e) {
        console.error("Failed to refresh conversations:", e);
      }
    }
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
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

  // The open chat is saved to Firestore as it goes (a moment after each answer), under one id
  // per chat, so the website and the Android app show the same Chat History. Before this,
  // the open chat lived only in this device's localStorage until a new chat was started.
  const chatIdRef = useRef(null);
  const lastSavedChatRef = useRef("");
  function saveCurrentChat(msgs = messages) {
    if (!msgs.some((m) => m.role === "user")) return;
    // Big pasted-photo previews would push the doc past Firestore's 1 MB limit; drop them.
    const json = JSON.stringify(msgs, (k, v) => (k === "imagePreview" && typeof v === "string" && v.length > 150000 ? undefined : v));
    if (json === lastSavedChatRef.current) return;
    lastSavedChatRef.current = json;
    if (!chatIdRef.current) {
      chatIdRef.current = Date.now();
      try { localStorage.setItem("ibuddie_chat_id", String(chatIdRef.current)); } catch { /* storage unavailable */ }
    }
    const firstUserMsg = msgs.find((m) => m.role === "user");
    const conv = {
      id: chatIdRef.current,
      title: firstUserMsg ? firstUserMsg.content.slice(0, 60) : "Untitled chat",
      messages: JSON.parse(json),
      subject,
      ts: Date.now(),
    };
    setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)].slice(0, 30));
    if (user?.uid) {
      setDoc(doc(db, "users", user.uid, "conversations", String(conv.id)), conv).catch((e) =>
        console.error("Failed to save conversation to Firestore:", e)
      );
    }
  }
  function setCurrentChatId(id) {
    chatIdRef.current = id;
    try {
      if (id) localStorage.setItem("ibuddie_chat_id", String(id));
      else localStorage.removeItem("ibuddie_chat_id");
    } catch { /* storage unavailable */ }
  }
  // Save a moment after the chat stops changing (streamed answers change it many times).
  useEffect(() => {
    if (loading || !messages.some((m) => m.role === "user")) return;
    const t = setTimeout(() => saveCurrentChat(messages), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, loading]);

  function startNewChat() {
    saveCurrentChat();
    setCurrentChatId(null);
    lastSavedChatRef.current = "";
    setMessages([]);
    setAttachedImage(null);
    setInput("");
  }

  function openConversation(conv) {
    saveCurrentChat();
    setCurrentChatId(conv.id);
    lastSavedChatRef.current = JSON.stringify(conv.messages || []);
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
    if (studySession.status !== "active" || studySession.paused) return;
    if (studySession.secondsLeft <= 0) {
      finishStudySession();
      return;
    }
    const t = setTimeout(() => {
      setStudySession((prev) => (prev.status === "active" ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : prev));
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studySession.status, studySession.secondsLeft, studySession.paused]);

  // Opens the plans sheet explaining that `feature`'s allowance is used up (or that the plan
  // doesn't include it), or an alert when no plan offers more. `body` is the server's
  // LIMIT_REACHED reply when there is one.
  function showLimitReached(feature, body = null) {
    if (isGuest) {
      setGuestLimitError("");
      setGuestLimitOpen(true);
      return;
    }
    const meta = LIMIT_FEATURES[feature];
    if (!meta) return;
    // Over the plan's fair-use line for the month (lib/usage.js): diagrams pause until the 1st.
    // Diagrams: none left, and this one isn't in iBuddie's library of saved diagrams yet.
    const missNote = body?.libraryMiss ? "That diagram isn't in iBuddie's saved library yet. " : "";
    if (body?.paused) {
      alert(`${missNote}You've made a lot of ${meta.many} this month, so new ones are paused until the 1st. Everything else keeps working.`);
      return;
    }
    const limit = body?.limit ?? featureLimit(currentPlan, feature);
    const better = body ? plans.find((p) => p.id === body.upgradeTo) || null : planForMore(plans, feature, limit);
    const when = PERIOD_WORD[meta.period];
    // The Android app sells nothing (appMode.js): say when it resets, never point to plans.
    if (IS_ANDROID_APP) {
      alert(missNote + (limit === 0
        ? `New ${meta.many} aren't part of your ${currentPlan.name} plan.`
        : `You've used all ${limit} ${meta.many} ${when}. ${meta.period === "day" ? "They reset at midnight." : "They reset on the 1st."}`));
      return;
    }
    if (!better) {
      alert(`${missNote}You've used all ${limit} ${meta.many} ${when}. ${meta.period === "day" ? "They reset at midnight." : "They reset on the 1st."}`);
      return;
    }
    setUpgradeReason(missNote + (limit === 0
      ? `New ${meta.many} are included from the ${better.name} plan.`
      : `You've used all ${limit} ${meta.many} ${when} on your ${currentPlan.name} plan. ${better.name} gives you ${allowanceText(feature, featureLimit(better, feature))}.`));
    setUpgradeOpen(true);
  }

  function openPlans(reason = "") {
    if (IS_ANDROID_APP) {
      if (reason) alert(`That isn't part of your ${currentPlan.name} plan.`);
      return;
    }
    setUpgradeReason(reason);
    setUpgradeOpen(true);
  }

  // Quick check against the meters before a request, so the upgrade sheet opens at once. The
  // server makes the real decision. `feature` null = unmetered.
  function canUse(feature) {
    if (!feature) return true;
    const charge = chargeOf(feature);
    if (isGuest) {
      if (charge !== "fastDoubt") return showLimitReached(charge), false;
      if (guestRemaining <= 0) return showLimitReached(charge), false;
      return true;
    }
    if (remainingOf(charge) <= 0) {
      showLimitReached(charge);
      return false;
    }
    return true;
  }

  // Handles the server refusing an AI request (limit, rate limit, guest allowance, too long).
  // Returns true when it did, so the caller just stops.
  async function handleRefusal(res) {
    const r = await readRefusal(res);
    if (!r) return false;
    if (r.kind === "limit") {
      showLimitReached(r.body.feature, r.body);
      refreshUsage();
    } else if (r.kind === "rate") {
      alert(RATE_MESSAGE);
    } else if (r.kind === "guest") {
      setGuestRemaining(0);
      setGuestLimitError("");
      setGuestLimitOpen(true);
    } else {
      alert(r.message);
    }
    return true;
  }

  // ---- iBuddie Genius (Elite): one check-in a day, kept on this device for the day ----
  const geniusKey = user?.uid ? `ibuddie_genius_${user.uid}` : null;
  const [genius, setGenius] = useState({ status: "idle", text: "" });
  useEffect(() => {
    if (!geniusKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(geniusKey) || "null");
      setGenius(saved?.date === new Date().toDateString() && saved.text ? { status: "done", text: saved.text } : { status: "idle", text: "" });
    } catch {
      setGenius({ status: "idle", text: "" });
    }
  }, [geniusKey]);

  // What Genius plans from: the student's own recent progress, already on this device.
  function geniusContext() {
    const days = (ts) => Math.max(0, Math.round((Date.now() - ts) / 86400000));
    const lines = [`Exam: ${exam}`, `Today: ${new Date().toDateString()}`, `Study streak: ${streakData.current || 0} days`];
    const tests = mockTestHistory.slice(0, 8);
    if (tests.length) {
      lines.push("Recent mock tests, newest first:");
      for (const r of tests) {
        const missed = [...new Set(r.wrongTopics || [])].slice(0, 4);
        lines.push(`- ${r.subject}${r.chapter ? ` (${r.chapter})` : ""}: ${r.score}/${r.total}, ${days(r.ts)} days ago${missed.length ? `; missed ${missed.join(", ")}` : ""}`);
      }
    } else {
      lines.push("No mock tests yet.");
    }
    for (const [subj, list] of Object.entries(analyzeWeakTopics())) {
      if (list.length) lines.push(`Weak topics in ${subj}: ${list.map((t) => t.topic).join(", ")}`);
    }
    const due = analyzeTopicRecency().slice(0, 6);
    if (due.length) lines.push(`Due for revision: ${due.map((t) => `${t.subject} ${t.topic} (${t.daysSince} days)`).join(", ")}`);
    return lines.join("\n").slice(0, 3900);
  }

  async function geniusCheckIn() {
    setGenius({ status: "loading", text: "" });
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ context: geniusContext() }),
      });
      if (await handleRefusal(res)) {
        setGenius({ status: "idle", text: "" });
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.text) throw new Error(`assistant ${res.status}`);
      setGenius({ status: "done", text: data.text });
      if (geniusKey) localStorage.setItem(geniusKey, JSON.stringify({ date: new Date().toDateString(), text: data.text }));
      spend("assistant");
    } catch (e) {
      console.error("Genius check-in failed:", e);
      setGenius({ status: "error", text: "" });
    }
  }

  // Free's daily bank questions are used up (plan.bankPracticePerDay).
  function showBankLimit(limit) {
    const reason = `You've done today's ${limit || 10} free practice questions — more at midnight. Upgrade for unlimited practice and fresh AI mock tests.`;
    if (isGuest || IS_ANDROID_APP) alert(IS_ANDROID_APP ? `You've done today's ${limit || 10} free practice questions — more at midnight.` : reason);
    else openPlans(reason);
  }

  // Questions from the content bank (/api/bank): pre-written, checked, and never counted
  // against an AI limit. → { questions } | { limited: true } | {} when the bank can't fill it
  // (then the caller generates live, as before the bank existed).
  async function bankQuestions({ subjectLabel, chapter, puc, count }) {
    try {
      const res = await fetch("/api/bank", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ action: "mock", exam, subject: subjectLabel, chapter, puc, count }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429 && data.code === "BANK_LIMIT") {
        showBankLimit(data.limit);
        return { limited: true };
      }
      return res.ok && data.questions?.length ? { questions: data.questions } : {};
    } catch {
      return {};
    }
  }

  // Daily Mock (no chapter) or Chapter Test. Checked bank questions first (free), then a test
  // written live at the exam's level.
  async function startMockTest({ fresh = false, chapter, puc, count = mockTest.count } = {}) {
    if (subject === "general") return;
    const meta = { kind: chapter ? "chapter" : "daily", exam, chapter: chapter || null, puc: chapter ? puc : null, count };
    const begin = (questions) => setMockTest({
      status: "active", ...meta, questions, currentIndex: 0, answers: {}, score: 0,
      timeLeft: questions.length * examPattern(exam).secondsPerQuestion,
    });
    const backToSetup = () => setMockTest((prev) => ({ ...prev, status: "setup" }));

    setMockTest((prev) => ({ ...prev, ...meta, status: "loading" }));
    if (!fresh) {
      const bank = await bankQuestions({ subjectLabel: currentSubject.label, chapter, puc: chapter ? puc : undefined, count });
      if (bank.limited) return backToSetup();
      if (bank.questions) return begin(bank.questions);
    }
    if (!canUse("mockTestLive")) return backToSetup();
    try {
      const res = await fetch("/api/mock-test", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ subject: currentSubject.label, exam, count, chapter, puc: chapter ? puc : undefined }),
      });
      if (await handleRefusal(res)) return backToSetup();
      const rawBody = await res.text();
      let data;
      try {
        data = JSON.parse(rawBody);
      } catch {
        throw new Error("The server had trouble writing this test. Please try again in a moment.");
      }
      if (!res.ok || !data.questions) throw new Error(data.message || `Server error (${res.status})`);
      spend(chargeOf("mockTestLive"));
      begin(data.questions);
    } catch (e) {
      console.error(e);
      alert(`Couldn't write the test: ${e.message}`);
      backToSetup();
    }
  }

  function selectMockAnswer(qIndex, optionIndex) {
    setMockTest((prev) => ({ ...prev, answers: { ...prev.answers, [qIndex]: optionIndex } }));
  }

  function finishMockTest() {
    setMockTest((prev) => {
      const testExam = prev.exam || exam;
      const marked = scoreTest(prev.questions, prev.answers, testExam);
      const wrongTopics = prev.questions.filter((q, i) => prev.answers[i] !== q.correctIndex && q.topic).map((q) => q.topic);
      const result = {
        subject: currentSubject.label, exam: testExam, kind: prev.kind || "daily",
        score: marked.correct, total: prev.questions.length, wrong: marked.wrong, marks: marked.marks, maxMarks: marked.maxMarks,
        wrongTopics, chapter: prev.chapter || null, puc: prev.puc || null, ts: Date.now(),
      };
      setMockTestHistory((h) => [result, ...h].slice(0, 60));

      if (user?.uid) {
        addDoc(collection(db, "users", user.uid, "mockTestResults"), result).catch((e) =>
          console.error("Failed to save mock test result:", e)
        );
        recordActivity("test", { score: marked.correct, total: prev.questions.length });
      }

      return { ...prev, status: "results", score: marked.correct, marks: marked.marks, maxMarks: marked.maxMarks };
    });
  }

  function resetMockTest() {
    setMockTest((prev) => ({ status: "setup", kind: prev.kind, exam: null, chapter: null, puc: null, count: prev.count, questions: [], currentIndex: 0, answers: {}, timeLeft: 0, score: 0 }));
  }

  function startStudySession() {
    setStudySession((prev) => ({ ...prev, status: "active", paused: false, secondsLeft: prev.durationMinutes * 60 }));
  }

  function finishStudySession() {
    setStudySession((prev) => ({ ...prev, status: "complete" }));
    if (user?.uid) recordActivity("study", { minutes: studySession.durationMinutes });
  }

  function resetStudySession() {
    setStudySession({ status: "setup", durationMinutes: studyMinutes, subjectId: "physics", topic: "", secondsLeft: 0, paused: false });
  }

  function formatStudyTimer(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }

  async function startRecallCheck(subj, topic) {
    if (!canUse("mockTestLive")) return;
    setRecallCheck({ subject: subj, topic, status: "loading", questions: [], currentIndex: 0, answers: {}, score: 0 });
    try {
      const subjectId = SUBJECTS.find((s) => s.label === subj)?.id;
      const res = await fetch("/api/mock-test", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ subject: subj, exam, count: 3, chapter: topic }),
      });
      if (await handleRefusal(res)) {
        setRecallCheck(null);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.questions) throw new Error(data.error || `Server error (${res.status})`);
      spend(chargeOf("mockTestLive"));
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

    setTopicsState({ status: "loading", list: [] });
    try {
      // The content bank first (cached, free); live generation only while it's empty.
      const q = new URLSearchParams({ what: "topics", exam, subject: currentSubject.label, puc: pucYear });
      const banked = await fetch(`/api/public?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (banked?.chapters?.length) {
        setTopicsState({ status: "results", list: banked.chapters });
        return;
      }
      const res = await fetch("/api/important-topics", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ subject: currentSubject.label, exam, puc: pucYear }),
      });
      if (await handleRefusal(res)) {
        setTopicsState({ status: "setup", list: [] });
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.chapters) throw new Error(data.message || data.error || `Server error (${res.status})`);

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

    setPyqStep("loading");
    try {
      // Chapter practice comes from the content bank (labelled practice-style, like before);
      // live generation only when the bank can't fill it.
      // Real past-paper questions on this chapter come first, each followed by a new question
      // iBuddie writes on the same concept; practice questions fill the rest.
      if (selectionType === "chapter") {
        let real = realQuestionsFor({ exam, subject: currentSubject.label, chapter: selection });
        try {
          const r = await fetch(`/api/public?what=pyqChapter&exam=${encodeURIComponent(exam)}&subject=${encodeURIComponent(currentSubject.label)}&chapter=${encodeURIComponent(selection)}`);
          const d = r.ok ? await r.json() : null;
          if (Array.isArray(d?.questions)) real = [...real, ...d.questions];
        } catch {
          // Bundled ones only.
        }
        if (real.length) {
          const pick = [...real].sort(() => Math.random() - 0.5).slice(0, 3);
          const refs = pick.map(({ paper, index }) => ({ paper, index }));
          const sameRef = (q, r) => q.basedOn?.paper === r.paper && q.basedOn?.index === r.index;
          let twins = [];
          // Checked twins already in the content bank first (no AI); new ones only for the rest.
          try {
            const res = await fetch("/api/bank", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...(await authHeaders()) },
              body: JSON.stringify({ action: "twins", exam, subject: currentSubject.label, chapter: selection, puc: pucYear, basedOn: refs }),
            });
            const data = res.ok ? await res.json() : null;
            twins = data?.twins || [];
          } catch {
            // Fall through to writing them.
          }
          const missing = refs.filter((r) => !twins.some((q) => sameRef(q, r)));
          if (missing.length) {
            try {
              const res = await fetch("/api/pyq", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...(await authHeaders()) },
                body: JSON.stringify({ subject: currentSubject.label, exam, puc: pucYear, chapter: selection, basedOn: missing }),
              });
              const data = res.ok ? await res.json() : null;
              twins = [...twins, ...(data?.questions || [])];
            } catch {
              // Real questions still show without their twins.
            }
          }
          const list = [];
          for (const r of pick) {
            list.push(r);
            const t = twins.find((q) => sameRef(q, r));
            if (t) list.push(t);
          }
          if (list.length < 6) {
            const bank = await bankQuestions({ subjectLabel: currentSubject.label, chapter: selection, puc: pucYear, count: 6 - list.length });
            if (bank.questions) list.push(...bank.questions);
          }
          setPyqList(list);
          setPyqStep("results");
          return;
        }
        const bank = await bankQuestions({ subjectLabel: currentSubject.label, chapter: selection, puc: pucYear, count: 6 });
        if (bank.limited) {
          setPyqStep("browse");
          return;
        }
        if (bank.questions) {
          setPyqList(bank.questions);
          setPyqStep("results");
          return;
        }
      }
      const res = await fetch("/api/pyq", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({
          subject: currentSubject.label,
          exam,
          puc: pucYear,
          chapter: selectionType === "chapter" ? selection : undefined,
        }),
      });
      if (await handleRefusal(res)) {
        setPyqStep("browse");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.questions) throw new Error(data.message || data.error || `Server error (${res.status})`);

      setPyqList(data.questions);
      setPyqStep("results");
    } catch (e) {
      console.error(e);
      alert(`Couldn't load practice questions: ${e.message}`);
      setPyqStep("browse");
    }
  }

  function selectPyqSet(setNumber, lang) {
    setPyqSetNumber(setNumber);
    setExpandedPyqIndex(null);

    if (pyqBrowseMode === "pdf") {
      const langs = pyqPdfCatalog?.[exam]?.[pyqSelection]?.sets?.[setNumber]?.langs || [];
      const pick = lang || (langs.length === 1 ? langs[0] : null);
      if (!langs.length) {
        setPyqStep("unavailable");
        return;
      }
      if (!pick) {
        setPyqStep("langs"); // the same booklet in English and bilingual versions
        return;
      }
      window.open(pyqPdfUrl(exam, pyqSelection, setNumber, pick), "_blank", "noopener,noreferrer");
      setPyqStep(lang ? "langs" : "sets"); // stay on the picker so they can open another one easily
      return;
    }

    const key = `${exam}_${pyqSelection}_${currentSubject.label}_${setNumber}`;
    const stored = STORED_PYQ_PAPERS[key];
    if (!stored && pyqPaperSets(pyqSelection)[setNumber]) {
      // A real paper from the content bank. Printed question numbers are kept (index n-1).
      setPyqStep("loading");
      fetch(`/api/public?what=pyqPaper&paper=${encodeURIComponent(key)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const list = (d?.questions || []).map((q, i) => q && { ...q, n: i + 1 }).filter(Boolean);
          setPyqList(list);
          setPyqStep(list.length ? "results" : "unavailable");
        })
        .catch(() => setPyqStep("unavailable"));
      return;
    }
    if (stored && stored.length > 0) {
      setPyqList(stored);
      setPyqStep("results");
      // Step-by-step solutions from the content bank, where checked ones exist.
      fetch(`/api/public?what=pyqSolutions&paper=${encodeURIComponent(key)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const sol = d?.solutions || {};
          if (!Object.keys(sol).length) return;
          setPyqList((cur) => (cur === stored ? stored.map((q, i) => (sol[i] ? { ...q, solution: sol[i] } : q)) : cur));
        })
        .catch(() => {});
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
    if (!canUse("studyPlan")) return;

    setStudyPlanStep("loading");
    try {
      const today = new Date();
      const target = new Date(studyExamDate);
      const daysRemaining = Math.max(1, Math.ceil((target - today) / (1000 * 60 * 60 * 24)));

      const res = await fetch("/api/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ weakTopics, exam, daysRemaining }),
      });
      if (await handleRefusal(res)) {
        setStudyPlanStep("analysis");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.plan) throw new Error(data.message || data.error || `Server error (${res.status})`);

      spend(chargeOf("studyPlan"));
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
    if (type === "battle") xpGain = { win: 40, draw: 25 }[meta.result] || 15;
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
    if (type === "battle") {
      update.totalBattles = increment(1);
      if (meta.result === "win") update.battleWins = increment(1);
    }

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
        battleWins: freshData.battleWins || 0,
      };
      const currentBadges = freshData.badges || [];
      const earnedNow = BADGE_DEFS.filter((b) => !currentBadges.includes(b.id) && b.check(statsForBadges));
      if (earnedNow.length > 0) {
        const updatedBadges = [...currentBadges, ...earnedNow.map((b) => b.id)];
        await setDoc(ref, { badges: updatedBadges }, { merge: true });
        setBadges(updatedBadges);
        setNewBadgeToast(earnedNow[0]);
        setTimeout(() => setNewBadgeToast(null), 4000);
      } else if (streakExtendedToday && newStreak.current >= 2) {
        setNewBadgeToast({ emoji: "🔥", title: `${newStreak.current}-day streak!`, label: "+15 XP for keeping it going" });
        setTimeout(() => setNewBadgeToast(null), 3500);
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
    // A visitor (not signed in at all, see main.jsx) has no session to ask about.
    if (!isGuest || isVisitor) return;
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

    if (!canUse(MODES[selectedModel]?.feature || null)) return { allowed: false };
    return { allowed: true };
  }

  // After an /api/ask answer starts: move the meters to what the server just counted.
  function noteAnswered(response) {
    const remaining = response.headers.get(GUEST_REMAINING_HEADER);
    if (remaining !== null) setGuestRemaining(Math.max(0, Number(remaining) || 0));
    const feature = response.headers.get("X-Usage-Feature");
    if (feature) spend(feature);
  }

  // Streams one /api/ask answer for the Tricks page into onText(fullText).
  // Returns "ok", "blocked" (limit or upgrade prompt shown) or "error".
  async function askAi(question, systemPrompt, onText) {
    if (!checkAskAllowance().allowed) return "blocked";
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ question, systemPrompt, mode: selectedModel }),
      });
      if (await handleRefusal(response)) return "blocked";
      if (!response.ok || !response.body) throw new Error("Stream failed");
      noteAnswered(response);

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
    if ((!question && !attachedImage) || loading || !online) return;
    if (question.length > MAX_QUESTION_CHARS) {
      alert(`Please keep your question under ${MAX_QUESTION_CHARS.toLocaleString("en-IN")} characters.`);
      return;
    }

    const { allowed } = checkAskAllowance();
    if (!allowed) return;

    // This chat so far, so iBuddie remembers what was already asked and answered ("explain
    // that again", "what about the second part?"). Text only, no photos; failed answers are
    // left out. The server keeps the last few turns (models.js historyTurns) and caps lengths.
    const history = messages
      .map((m) => ({ ...m, text: m.role === "user" ? m.content : m.body || (m.imageRef ? `(iBuddie drew a study diagram: ${m.topic || "diagram"})` : "") }))
      .filter((m) => !m.failed && m.body !== BUSY_REPLY && m.text)
      .map((m) => ({ role: m.role, content: String(m.text).slice(0, HISTORY_CHARS) }))
      .slice(-HISTORY_TURNS);

    setInput("");
    const imageForSend = attachedImage;
    setAttachedImage(null);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: displayText || question || "(sent an image)", ...(imageForSend?.previewUrl ? { imagePreview: imageForSend.previewUrl } : {}), subject, exam, model: selectedModel, ts: Date.now() },
    ]);
    setLoading(true);

    const isGeneral = subject === "general";
    const conciseInstruction = "Keep the explanation focused and concise — 150-250 words unless the question genuinely needs a longer worked example or derivation.";
    const codeInstruction = "If the answer includes code, wrap ONLY the code in a fenced block using triple backticks with the language name right after the opening backticks, e.g. ```python\\ncode here\\n```. Never use any other markdown symbols like ** or # anywhere.";
    const formulaInstruction = "Write every formula on its own line in plain text like F = kq1q2/r², U = (1/2)CV², s = ut + (1/2)at², 3s² 3p³. Write powers with small superscript characters (², ³, ⁻¹, ⁻², ⁿ) and never with ^; if a power is too complex for them, say it in words, e.g. e to the power (−t/RC). Write subscripts as plain characters (q1, v0, ε0). Use real symbols (×, ÷, √, π, ε, μ, λ, θ, Δ, →, ⇌) and never LaTeX such as \\frac or $...$.";
    const toneInstruction = "Speak like a warm, encouraging friend and guide — patient and human, never robotic or overly formal. It's fine to sound like a supportive senior/tutor, not a textbook.";
    const languageInstruction = "iBuddie supports English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, and Bengali — including students who mix languages or type in Roman script the way they actually text, e.g. \"Current electricity easy agi explain madi\" (Romanized Kannada + English) or \"Bhai electrochemistry samjha do\" (Hindi + English). Detect whichever language(s) and script the student used — native script or Romanized — and reply naturally in that same style: mix in English scientific/technical terms the way students in that region actually speak (Hinglish, Kanglish, Tanglish, and so on), rather than translating everything into pure formal Kannada/Hindi/etc. or switching entirely into English. If the student wrote in plain English, reply in English. If the language is genuinely ambiguous, default to English. The TOPIC: and DIFFICULTY: header lines below must always stay in exactly this English format regardless of the reply language, since the app parses them — only the explanation after them should switch language.";
    const systemPrompt = isGeneral
      ? `You are iBuddie's AI Mentor in General mode — a clear, well-researched assistant anyone can use for any question, not limited to exam prep.
Answer accurately and helpfully, structured with short paragraphs or numbered steps where useful. ${codeInstruction} ${formulaInstruction} ${conciseInstruction} ${toneInstruction} ${languageInstruction}
Format your response EXACTLY as:
TOPIC: <short topic name for what this question is about>
DIFFICULTY: <Basic, Intermediate, or Advanced>
<then a blank line, then your full answer.>`
      : `You are iBuddie's AI Mentor, an expert ${currentSubject.label} tutor for Indian Class 11-12 students preparing for ${exam}.
Answer the student's doubt clearly and step by step, matched to the ${exam} syllabus and difficulty level. ${codeInstruction} ${formulaInstruction} ${conciseInstruction} ${toneInstruction} ${languageInstruction}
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
          mode: selectedModel,
          subject,
          history,
        }),
      });

      // Refused (out of doubts, out of guest questions, too fast, too long): show the right
      // prompt rather than an error bubble, and hand the student back what they'd just typed
      // instead of stranding it in the thread.
      if (await handleRefusal(response)) {
        setMessages((prev) => prev.slice(0, -1));
        if (overrideQuestion == null) setInput(question);
        setAttachedImage(imageForSend);
        return;
      }

      if (!response.ok || !response.body) throw new Error("Stream failed");

      // The usage headers are sent only once the AI has actually answered — the server
      // doesn't count a question until then, so a failed request never carries them.
      noteAnswered(response);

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
      setMessages((prev) => [...prev, { role: "assistant", topic: "", difficulty: "", body: BUSY_REPLY, subject, failed: true }]);
    } finally {
      setLoading(false);
    }
  }

  // Study diagrams (paid plans, api/image.js): draws `prompt` — what the student typed, or a
  // diagram for the answer they're reading (`context`). Not study material → a friendly no,
  // and it isn't counted. The chat keeps only the image's R2 key; /api/image signs a link
  // each time it's shown.
  async function drawDiagram(prompt, { context = "", displayText = "" } = {}) {
    const text = String(prompt || "").trim();
    if (loading) return;
    if (text.length < 3) {
      alert("Type what to draw first, e.g. \"labelled diagram of the human heart\", then tap the diagram button.");
      return;
    }
    if (text.length > 500) {
      alert("Please keep the diagram request under 500 characters.");
      return;
    }
    // No pre-check against the meter: with none left (or on Free) the server still serves
    // diagrams already in iBuddie's library, and says so when it hasn't got this one.
    if (!displayText) setInput("");
    setMessages((prev) => [...prev, { role: "user", content: displayText || `Draw: ${text}`, subject, exam, ts: Date.now() }]);
    setDrawing(true);
    setLoading(true);
    try {
      const response = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ prompt: text, subject: currentSubject.label, exam, context }),
      });
      if (await handleRefusal(response)) {
        setMessages((prev) => prev.slice(0, -1));
        if (!displayText) setInput(text);
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (response.status === 422) {
        setMessages((prev) => [...prev, { role: "assistant", topic: "", difficulty: "", body: data.message || "iBuddie only draws study diagrams.", subject, ts: Date.now() }]);
        return;
      }
      if (!response.ok || !data.ref) throw new Error(data.error || `image ${response.status}`);
      if (!data.saved) spend("image");
      setMessages((prev) => [...prev, { role: "assistant", topic: data.title || "Study diagram", difficulty: "", body: "", imageRef: data.ref, subject, ts: Date.now() }]);
      recordActivity("doubt");
    } catch (e) {
      console.error("Diagram failed:", e);
      setMessages((prev) => [...prev, { role: "assistant", topic: "", difficulty: "", body: "iBuddie couldn't draw that just now. It wasn't counted — please try again in a moment.", subject, failed: true }]);
    } finally {
      setDrawing(false);
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  // Builds a self-contained prompt with the original question and what was already explained,
  // so the AI can genuinely try a different angle instead of repeating itself.
  function explainDifferently(assistantIndex) {
    const originalQuestion = messages[assistantIndex - 1]?.content;
    const previousAnswer = messages[assistantIndex]?.body;
    if (!originalQuestion || !previousAnswer || loading) return;
    const prompt = `I asked: "${originalQuestion}"\n\nYou explained: "${previousAnswer.slice(0, 600)}"\n\nI still don't fully understand — can you explain this again in a different way? Try a simpler analogy or break it into smaller steps, don't just repeat the same explanation.`;
    sendMessage(prompt, "Can you explain that differently? I'm still confused.");
  }

  // Follow-up chips under an answer. Each prompt carries the original question and the answer
  // it builds on, so it works even when that answer is older than the turns sent as history.
  function askFollowUp(assistantIndex, kind) {
    const originalQuestion = messages[assistantIndex - 1]?.content;
    const previousAnswer = messages[assistantIndex]?.body;
    if (!originalQuestion || !previousAnswer || loading) return;
    const context = `I asked: "${originalQuestion}"\n\nYou explained: "${previousAnswer.slice(0, 600)}"\n\n`;
    if (kind === "practice") {
      sendMessage(`${context}Give me one ${exam}-style practice question on this same concept (with four options if it suits the topic). Then give the correct answer with a short worked solution.`, "Give me a practice question on this.");
    } else if (kind === "kanglish") {
      sendMessage(`${context}Explain this again in Kanglish — simple Kannada written in English letters, mixed with the English technical terms, the way Karnataka students actually talk.`, "Explain this in Kanglish.");
    }
  }

  function chooseSubject(id) {
    setSubject(id);
    setPyqStep("browse");
    setPyqSetNumber("");
    setPyqBrowseMode("questions");
    setMockTestChapter("");
  }

  function handleFileSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    // At most 1024 px on the long side: smaller uploads, fewer image tokens (spec §2).
    shrinkImage(file)
      .then(setAttachedImage)
      .catch((err) => alert(err.message || "Couldn't read that image."));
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
            if (isPaidPlan) setVoiceCallOpen(true);
            else openPlans("Live voice calls are included in every paid plan.");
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
  }, [wakeWordEnabled, recording, voiceCallOpen, voiceLang, isPaidPlan]);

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
    setSpeakingIndex(index);

    // Paid plans get the natural Sarvam AI voice; free users (and any Sarvam failure) fall back to the free browser voice
    if (isPaidPlan) {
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

  // Exam Season Pass: one payment for Pro until the season ends (src/seasonPass.js). The server
  // grants it after checking the payment with Razorpay; this just shows the result.
  async function handleSeasonPass() {
    if (IS_ANDROID_APP || !seasonSale) return;
    if (isGuest) {
      setUpgradeOpen(false);
      setGuestLimitError("");
      setGuestLimitOpen(true);
      return;
    }
    setSeasonBusy(true);
    try {
      const r = await buySeasonPass({ name: user?.name || "", color: ACCENT });
      if (r.ok) {
        const entry = { active: true, planId: seasonSale.planId, expiresAt: r.expiresAt, source: "season" };
        setSubscriptions((prev) => ({ ...prev, season: entry }));
        setUpgradeOpen(false);
        refreshUsage();
        alert(`You're on the ${seasonSale.title}! ${planById(plans, seasonSale.planId).name} until ${new Date(r.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.`);
      }
    } catch (e) {
      alert(e.message);
    } finally {
      setSeasonBusy(false);
    }
  }

  // Starts Razorpay checkout for a paid plan. When the student is moving up from another paid
  // plan, the old plan's auto-renewal is cancelled once the new one is paid for (they keep
  // the old plan until its paid period ends, but the better plan applies right away).
  async function handleUpgrade(tier) {
    const plan = planById(plans, tier);
    if (!plan || plan.price <= 0 || IS_ANDROID_APP) return;
    // A guest has no account for a subscription to attach to — send them to sign in first.
    if (isGuest) {
      setUpgradeOpen(false);
      setGuestLimitError("");
      setGuestLimitOpen(true);
      return;
    }
    const previous = activeSubscription(subscriptions);
    setUpgradeBusy(tier);
    try {
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        alert("Couldn't load payment gateway. Check your connection and try again.");
        setUpgradeBusy(null);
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
        name: `iBuddie ${plan.name}`,
        description: `${plan.name} plan — ₹${plan.price}/month, auto-renews`,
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
              const entry = { active: true, expiresAt, subscriptionId: response.razorpay_subscription_id, status: "activated" };
              await updateDoc(doc(db, "users", user.uid), { [`subscriptions.${tier}`]: entry });
              setSubscriptions((prev) => ({ ...prev, [tier]: entry }));
              setUpgradeOpen(false);
              if (previous?.subscriptionId && previous.subscriptionId !== entry.subscriptionId) {
                fetch("/api/cancel-subscription", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ subscriptionId: previous.subscriptionId }),
                }).catch((e) => console.error("Couldn't stop the old plan's auto-renewal:", e));
              }
              alert(`You're now on iBuddie ${plan.name}! It renews at ₹${plan.price}/month until you cancel.`);
            } else {
              alert("Payment verification failed. If money was deducted, contact support.");
            }
          } catch (e) {
            console.error(e);
            alert("Something went wrong verifying your payment. Contact support if you were charged.");
          } finally {
            setUpgradeBusy(null);
          }
        },
        modal: {
          ondismiss: () => setUpgradeBusy(null),
        },
        prefill: { name: user?.name || "" },
        theme: { color: ACCENT },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (e) {
      console.error(e);
      alert(e.message && !/fetch/i.test(e.message) ? e.message : "Couldn't start checkout. Please try again.");
      setUpgradeBusy(null);
    }
  }

  async function clearAllHistory() {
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
  }

  async function handleCancelSubscription() {
    const sub = activeSubscription(subscriptions);
    if (!sub?.subscriptionId) return;
    const name = planById(plans, sub.planId).name;
    if (!window.confirm(`Stop auto-renewal for ${name}? You'll keep ${name} until the current billing period ends.`)) return;

    setCancelBusy(true);
    try {
      const res = await fetch("/api/cancel-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId: sub.subscriptionId }),
      });
      const result = await res.json();
      if (res.ok && result.success) {
        alert(`Auto-renewal turned off for ${name}. You'll keep it until it expires, then move to the Free plan.`);
      } else {
        alert("Couldn't cancel right now. Please try again.");
      }
    } catch (e) {
      console.error(e);
      alert("Couldn't cancel right now. Please try again.");
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <div data-ibuddie-theme={theme} className="ibuddie-root" style={{ ...(keyboardUp ? { height: viewport.height } : null), ...(online ? null : { paddingTop: OFFLINE_BAR, boxSizing: "border-box" }), width: "100%", display: "flex", background: "var(--ibuddie-sidebar-bg)", backgroundImage: "linear-gradient(var(--ibuddie-sidebar-border) 1px, transparent 1px), linear-gradient(90deg, var(--ibuddie-sidebar-border) 1px, transparent 1px)", backgroundSize: "32px 32px", fontFamily: "'Inter', system-ui, sans-serif", overflow: "hidden" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
        ::placeholder { color: ${T.ink3}; }
        textarea:focus { outline: none; }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        .ibuddie-root, .ibuddie-main { height: 100vh; }
        @supports (height: 100dvh) { .ibuddie-root, .ibuddie-main { height: 100dvh; } }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        [data-ibuddie-theme] {
          --ibuddie-sidebar-bg: ${T.paper};
          --ibuddie-sidebar-border: ${T.rule};
          --ibuddie-sidebar-text: ${T.ink};
          --ibuddie-sidebar-muted: ${T.ink3};
          --ibuddie-sidebar-gold-text: ${T.goldDark};
          --ibuddie-sidebar-chip-bg: rgba(23,20,15,0.06);
          --ibuddie-nav-bg: ${T.card};
          --ibuddie-nav-active-bg: ${T.goldSoft};
          --ibuddie-nav-active-text: ${T.goldDark};
          --ibuddie-nav-pill-bg: ${T.ink};
          --ibuddie-nav-pill-text: ${T.paper};
          --ibuddie-wordmark: url("/brand/ibuddie-wordmark-on-light.svg");
        }
        [data-ibuddie-theme="dark"] {
          --ibuddie-sidebar-bg: #201C15;
          --ibuddie-sidebar-border: #3A342A;
          --ibuddie-sidebar-text: ${T.paper};
          --ibuddie-sidebar-muted: #B0A28C;
          --ibuddie-sidebar-gold-text: #E0B24D;
          --ibuddie-sidebar-chip-bg: rgba(255,255,255,0.08);
          --ibuddie-nav-bg: #1A1712;
          --ibuddie-nav-active-bg: rgba(224,178,77,0.16);
          --ibuddie-nav-active-text: #E0B24D;
          --ibuddie-nav-pill-bg: ${T.paper};
          --ibuddie-nav-pill-text: ${T.ink};
          --ibuddie-wordmark: url("/brand/ibuddie-wordmark-on-dark.svg");
        }
        @media (max-width: 768px) {
          .ibuddie-main { padding-top: 12px !important; padding-left: 12px !important; padding-right: 12px !important; }
        }
      `}</style>

      {/* Navigation: sidebar (laptop), rail + list pane (tablet), bottom tabs (mobile) — all from src/nav.js */}
      {bp === "laptop" && !sidebarCollapsed && (
        <Sidebar
          view={view}
          onGo={goTo}
          onNewChat={() => { startNewChat(); setView("doubt"); }}
          onCollapse={() => setSidebarCollapsed(true)}
          plan={{ paid: isPaidPlan, name: currentPlan.name }}
          onPlan={() => setSettingsOpen(true)}
          invites={collegeInvites}
          user={{ name: user?.name, detail: [pucYear === "1st" ? "1st PUC" : "2nd PUC", exam, currentPlan.name].join(" · "), signedOut: isGuest }}
          onSettings={() => setSettingsOpen(true)}
          onSignIn={() => onExitGuest("choice")}
          history={historyProps}
        />
      )}
      {(bp === "tablet" || (bp === "laptop" && sidebarCollapsed)) && (
        <>
          <Rail
            view={view}
            paneGroup={paneGroup}
            onGroup={onRailGroup}
            invites={collegeInvites}
            userName={user?.name}
            onSettings={() => setSettingsOpen(true)}
            onExpand={bp === "laptop" ? () => { setSidebarCollapsed(false); setPaneGroup(null); } : null}
          />
          {paneGroup && (
            <RailPane
              groupKey={paneGroup}
              view={view}
              onGo={(key) => { goTo(key); setPaneGroup(null); }}
              onNewChat={() => { startNewChat(); setView("doubt"); }}
              onClose={() => setPaneGroup(null)}
              history={historyProps}
              invites={collegeInvites}
            />
          )}
        </>
      )}
      {bp === "mobile" && !keyboardUp && <TabBar view={view} onTab={onTab} invites={collegeInvites} />}
      {!online && (
        <div role="status" style={{ position: "fixed", top: 0, left: 0, right: 0, height: OFFLINE_BAR, lineHeight: `${OFFLINE_BAR}px`, zIndex: 70, textAlign: "center", padding: "0 10px", background: T.ink, color: T.paper, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", pointerEvents: "none" }}>
          You're offline · Formulas and past chats still work
        </div>
      )}
      {bp === "mobile" && historyOpen && <HistorySheet onClose={() => setHistoryOpen(false)} history={historyProps} />}

      {/* Main */}
      <div className="ibuddie-main" style={{ flex: 1, display: "flex", padding: keyboardUp ? "14px 10px 8px" : bp === "mobile" ? `14px 10px calc(${TAB_BAR_HEIGHT + 10}px + env(safe-area-inset-bottom))` : isMobile ? "14px 10px 22px" : "8px 10px 22px", boxSizing: "border-box", gap: 20, minWidth: 0, height: keyboardUp ? viewport.height : undefined, overflow: "hidden" }}>
        <div className="ib-views" style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, position: "relative", isolation: "isolate" }}>
          {/* Live 3D world behind every page (src/ui/Scene3D.jsx) */}
          <Scene3D className="ib-bg3d" dark={theme === "dark"} />
          {/* Top bar */}
          <div className="ib-topbar" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: isMobile ? 10 : 3, gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              {bp === "mobile" && view === "doubt" ? (
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}><BrandIcon size={28} /><Wordmark height={24} /></span>
              ) : (
                <span style={{ fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, color: T.ink3, letterSpacing: "0.1em", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {bp === "mobile" ? itemLabel(view) : `AI Mentor · ${itemLabel(view)}`}
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: bp === "mobile" ? 6 : 14, position: "relative", flexShrink: 0 }}>
              {bp === "mobile" && view === "doubt" && (
                <button onClick={() => goTo("history")} aria-label="Chat history" title="Chat history" style={{ width: 36, height: 36, borderRadius: 999, border: `1px solid ${T.rule2}`, background: T.card, color: T.ink2, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <History size={16} />
                </button>
              )}
              {user?.uid && (
                <button
                  onClick={() => setAchievementsOpen(true)}
                  title="Streak and XP"
                  style={{ display: "flex", alignItems: "center", gap: 6, height: bp === "mobile" ? 36 : undefined, background: T.card, padding: bp === "mobile" ? "0 10px" : "5px 12px", borderRadius: 999, border: bp === "mobile" ? `1px solid ${T.rule2}` : "none", boxShadow: bp === "mobile" ? "none" : "0 1px 4px rgba(20,15,5,0.25)", cursor: "pointer", fontFamily: "inherit" }}
                >
                  <Flame size={15} color={streakData.current > 0 ? "#D9720D" : T.ink3} fill={streakData.current > 0 ? "#D9720D" : "none"} />
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: T.ink }}><Pop3D value={streakData.current}><CountUp value={streakData.current} /></Pop3D></span>
                  {bp !== "mobile" && <span style={{ fontSize: 11, color: T.ink3, borderLeft: `1px solid ${T.rule}`, paddingLeft: 8, marginLeft: 1 }}><Pop3D value={xp}><CountUp value={xp} /></Pop3D> XP</span>}
                </button>
              )}
              <NoticeBell notices={notices} isMobile={isMobile} unreadReplies={supportUnread ? 1 : 0} onOpenReports={() => setReportOpen("mine")} />
              {isGuest ? (
                <button
                  onClick={() => onExitGuest("choice")}
                  style={{ height: 36, padding: "0 16px", borderRadius: 999, border: "none", background: T.ink, color: "#fff", fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}
                >
                  Sign in
                </button>
              ) : bp === "mobile" ? (
                <button
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-label="Account menu"
                  style={{ width: 36, height: 36, borderRadius: "50%", border: "none", background: T.goldSoft, color: T.goldDark, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}
                >
                  {(user?.name || "A")[0].toUpperCase()}
                </button>
              ) : (
                <div
                  onClick={() => setProfileOpen((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 8, background: T.card, padding: "5px 10px 5px 5px", borderRadius: 999, boxShadow: "0 1px 4px rgba(20,15,5,0.25)", cursor: "pointer" }}
                >
                  <div style={{ width: 26, height: 26, borderRadius: "50%", background: ACCENT, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                    {(user?.name || "A")[0].toUpperCase()}
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 600, color: T.ink, whiteSpace: "nowrap" }}>Hi, {user?.name || "there"}</span>
                  <ChevronDown size={14} color={T.ink3} />
                </div>
              )}
              {profileOpen && (
                <div style={{ position: "absolute", top: 44, right: 0, background: T.card, borderRadius: 12, boxShadow: "0 8px 24px rgba(20,15,5,0.18)", padding: 6, minWidth: 160, zIndex: 10 }}>
                  <div style={{ padding: "8px 12px", fontSize: 12, color: T.ink3, borderBottom: `1px solid ${T.rule}`, marginBottom: 4 }}>
                    {user?.name || "Account"}
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setSettingsOpen(true); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: T.ink, borderRadius: 8, cursor: "pointer" }}
                  >
                    Settings
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setReportOpen("new"); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: T.ink, borderRadius: 8, cursor: "pointer" }}
                  >
                    Report a problem
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); setReportOpen("mine"); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: T.ink, borderRadius: 8, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}
                  >
                    My reports{supportUnread && <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#D9420D" }} />}
                  </div>
                  <div
                    onClick={() => { setProfileOpen(false); onLogout && onLogout(); }}
                    style={{ padding: "8px 12px", fontSize: 13, fontWeight: 500, color: T.red, borderRadius: 8, cursor: "pointer" }}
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

          {HUB_VIEWS.includes(view) && <Hub key={view} hubView={view} onGo={goTo} invites={collegeInvites} planName={currentPlan.name} mockHistory={mockTestHistory}
            revisionDue={view === "topicshub" ? analyzeTopicRecency().length : 0}
            formulaCount={view === "topicshub" ? Object.values(FORMULA_BANK).reduce((n, ys) => n + Object.values(ys).reduce((m, chs) => m + Object.values(chs).reduce((k, l) => k + l.length, 0), 0), 0) : 0}
            onFormulaOpen={(subjLabel, year, chapter) => {
              const id = SUBJECTS.find((x) => x.label === subjLabel)?.id;
              if (id) setSubject(id);
              setFormulaPucYear(year);
              setFormulaChapter(chapter);
              setView("formulas");
            }} />}

          {view === "college" && <CollegeHub bp={bp} isGuest={isGuest} onSignIn={onExitGuest} onInvitesChange={setCollegeInvites} />}

          {/* Chat card */}
          {view === "doubt" && (
          <div style={{ flex: 1, display: "flex", gap: 16, minHeight: 0, minWidth: 0 }}>
          <div
            className="ibuddie-doubt-card"
            style={bp === "mobile"
              ? { flex: 1, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }
              : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 20, display: "flex", flexDirection: "column", minHeight: 0, minWidth: 0 }}
          >
            {messages.length === 0 ? (
              <DoubtHome
                compact={bp === "mobile"}
                name={isGuest ? "" : user?.name}
                tagline={isGuest ? "" : [pucYear === "1st" ? "1st PUC" : "2nd PUC", exam, collegeName].filter(Boolean).join(" · ")}
                exam={exam}
                exams={EXAMS}
                onExam={setExam}
                subject={subject}
                subjects={SUBJECTS}
                onSubject={chooseSubject}
                streak={streakData.current}
                usage={usageCardFor(selectedModel)}
                onUpgrade={isGuest || IS_ANDROID_APP ? null : isPaidPlan && currentPlan.id === "elite" ? null : () => openPlans()}
                onGo={goTo}
                onPrompt={(text) => setInput(text)}
                poster={<HomePoster poster={poster} compact={bp === "mobile"} onClose={posterDone} />}
                genius={!isGuest && featureLimit(currentPlan, "assistant") > 0
                  ? <GeniusCard state={genius} left={remainingOf("assistant")} onCheckIn={geniusCheckIn} />
                  : null}
              />
            ) : (
              <>
                {/* Context bar: back to the Doubt Desk home, what this doubt is about, exam */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 12, marginBottom: 4, borderBottom: `1px solid ${T.rule}`, flexShrink: 0 }}>
                  <button onClick={startNewChat} aria-label="New doubt" title="Back to Doubt Desk (this chat is saved in history)" style={{ width: 36, height: 36, borderRadius: 10, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <ChevronLeft size={20} color={T.ink} />
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {messages.find((m) => m.role === "assistant" && m.topic)?.topic || messages.find((m) => m.role === "user")?.content || "Doubt"}
                    </div>
                    <div style={{ fontSize: 12, color: T.ink3 }}>{currentSubject.label} · {exam}</div>
                  </div>
                  {bp !== "mobile" && <Segmented options={EXAMS} value={exam} onChange={setExam} size="sm" style={{ flexShrink: 0 }} />}
                </div>

                <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 22, minHeight: 0, padding: "14px 2px 6px" }}>
                  <div style={{ width: "100%", maxWidth: 760, margin: "0 auto", display: "flex", flexDirection: "column", gap: 22 }}>
                  {messages.map((m, i) =>
                    m.role === "user" ? (
                      <div key={i} className="ib-msg-user" style={{ alignSelf: "flex-end", maxWidth: "85%" }}>
                        <div style={{ background: T.ink, color: T.paper, padding: "11px 15px", borderRadius: "18px 18px 4px 18px", fontSize: bp === "mobile" ? 14 : 15, lineHeight: "22px", textAlign: "left", whiteSpace: "pre-wrap" }}>
                          {m.imagePreview && (
                            <img src={m.imagePreview} alt="Attached" style={{ width: "100%", maxWidth: 220, borderRadius: 10, marginBottom: 8, display: "block" }} />
                          )}
                          {m.content}
                        </div>
                      </div>
                    ) : (
                      <div key={i} className="ib-msg-ai" style={{ alignSelf: "stretch", minWidth: 0, background: "#FFFFFF", border: `1px solid ${T.rule}`, borderRadius: "4px 18px 18px 18px", padding: bp === "mobile" ? "12px 14px" : "14px 18px", boxShadow: "0 2px 10px rgba(23,20,15,.06)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8, flexWrap: "wrap" }}>
                          <span style={{ width: 24, height: 24, borderRadius: 7, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <Sparkles size={13} color={T.gold} />
                          </span>
                          <span style={{ fontSize: 13.5, fontWeight: 700, color: T.ink }}>iBuddie</span>
                          {MODES[messages[i - 1]?.model] && <span style={{ fontSize: 12, color: T.ink3 }}>· {MODES[messages[i - 1].model].short}</span>}
                          {m.subject && m.subject !== "general" && <Tag subject={SUBJECTS.find((s) => s.id === m.subject)?.label}>{SUBJECTS.find((s) => s.id === m.subject)?.label}</Tag>}
                          {m.difficulty && <Tag bg={T.sunk} fg={T.ink2}>{m.difficulty}</Tag>}
                        </div>
                        {m.topic && <div style={{ fontSize: 12.5, fontWeight: 600, color: T.ink2, marginBottom: 6 }}>{m.topic}</div>}
                        {m.imageRef && (
                          <a href={`/api/image?ref=${encodeURIComponent(m.imageRef)}`} target="_blank" rel="noreferrer" title="Open full size">
                            <img src={`/api/image?ref=${encodeURIComponent(m.imageRef)}`} alt={m.topic || "Study diagram"} loading="lazy"
                              style={{ display: "block", width: "100%", maxWidth: 560, borderRadius: 14, border: `1px solid ${T.rule}`, background: "#fff", margin: "4px 0 4px" }} />
                          </a>
                        )}
                        {m.imageRef && <div style={{ fontSize: 11.5, color: T.ink3, marginBottom: 8 }}>AI-drawn — check the labels with your textbook. Tap to open full size.</div>}
                        <div className="ib-answer" style={{ fontSize: bp === "mobile" ? 14 : 15, lineHeight: "24px", color: T.ink, textAlign: "left" }}>
                          {parseMessageSegments(m.body).map((seg, si) =>
                            seg.type === "code" ? (
                              <div key={si} style={{ background: "#1E1E1E", borderRadius: 12, overflow: "hidden", margin: "8px 0" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 14px", background: "#2A2A2A" }}>
                                  <span style={{ fontSize: 12, color: "#B5B0A8", fontFamily: "monospace" }}>{seg.language}</span>
                                  <button
                                    onClick={() => copyCodeBlock(seg.content, `${i}-${si}`)}
                                    style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer", color: "#B5B0A8", fontSize: 11.5, border: "none", background: "transparent", fontFamily: "inherit", padding: 4 }}
                                  >
                                    {copiedCodeKey === `${i}-${si}` ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy code</>}
                                  </button>
                                </div>
                                <pre style={{ margin: 0, padding: "14px 16px", overflowX: "auto", fontSize: 13.5, lineHeight: 1.6, color: "#E8E6E1", fontFamily: "'SF Mono', Consolas, monospace", textAlign: "left" }}>
                                  <code>{seg.content}</code>
                                </pre>
                              </div>
                            ) : (
                              seg.content.trim() && <AnswerText key={si} text={seg.content.trim()} />
                            )
                          )}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", marginTop: 2 }}>
                          {[
                            { key: "copy", show: true, onClick: () => copyToClipboard(m.body, i), icon: copiedIndex === i ? Check : Copy, text: copiedIndex === i ? "Copied" : "Copy" },
                            { key: "listen", show: true, onClick: () => speakMessage(m.body, i), icon: loadingIndex === i ? Loader2 : speakingIndex === i ? VolumeX : Volume2, text: loadingIndex === i ? "Loading…" : speakingIndex === i ? "Stop" : "Listen", spin: loadingIndex === i, color: speakingIndex === i ? T.green : undefined },
                            { key: "shortcut", show: Boolean(m.body && messages[i - 1]?.content), onClick: () => showShortcut(i), icon: Zap, text: "Shortcut" },
                          ].filter((a) => a.show).map((a) => (
                            <button key={a.key} onClick={a.onClick} style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 32, padding: "0 8px", borderRadius: 8, border: "none", background: "transparent", cursor: "pointer", color: a.color || T.ink3, fontSize: 12, fontFamily: "inherit" }}>
                              <a.icon size={14} style={a.spin ? { animation: "spin 0.8s linear infinite" } : undefined} /> {a.text}
                            </button>
                          ))}
                        </div>
                        {/* Follow-ups turn one doubt into a short learning loop (last answer only) */}
                        {i === messages.length - 1 && !loading && m.body && messages[i - 1]?.content && (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                            <Chip variant="gold" onClick={() => explainDifferently(i)}><Sparkles size={12} /> Explain simpler</Chip>
                            <Chip onClick={() => askFollowUp(i, "practice")}>Give me a practice question</Chip>
                            <Chip onClick={() => askFollowUp(i, "kanglish")}>Explain in Kanglish</Chip>
                            {!isGuest && <Chip onClick={() => drawDiagram(`A study diagram that explains: ${messages[i - 1].content}`, { context: m.body.slice(0, 600), displayText: "Show me a diagram of this." })}><Shapes size={12} /> Show me a diagram</Chip>}
                          </div>
                        )}
                      </div>
                    )
                  )}
                  {loading && (
                    <div className="ib-msg-ai" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: T.ink3 }}>
                      <span className="ib-think-orb" style={{ width: 24, height: 24, borderRadius: 7, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Sparkles size={13} color={T.gold} className="ib-think-spark" />
                      </span>
                      <span className="ib-think-text">{drawing ? "iBuddie is drawing your diagram (can take up to a minute)" : "iBuddie is thinking"}</span>
                      <span className="ib-dots" aria-hidden="true"><i /><i /><i /></span>
                    </div>
                  )}
                  </div>
                </div>
              </>
            )}

            {/* Ask box (src/ui/Composer.jsx) */}
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelected} style={{ display: "none" }} />
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileSelected} style={{ display: "none" }} />
            <Composer
              compact={bp === "mobile"}
              style={{ marginTop: 12, flexShrink: 0 }}
              value={input}
              onChange={setInput}
              onKeyDown={handleKeyDown}
              placeholder={!online ? "You're offline. Connect to the internet to ask a doubt." : subject === "general" ? "Type any question…" : `Type your ${currentSubject.label.toLowerCase()} doubt here…`}
              onSend={() => sendMessage()}
              canSend={online && !loading && Boolean(input.trim() || attachedImage)}
              sending={loading}
              attachment={attachedImage}
              onRemoveAttachment={() => setAttachedImage(null)}
              onAttach={() => fileInputRef.current?.click()}
              onCamera={() => cameraInputRef.current?.click()}
              onDraw={isGuest ? undefined : () => drawDiagram(input)}
              recording={recording}
              onMic={toggleVoiceInput}
              voiceLangLabel={voiceLang === "en-IN" ? "EN" : "ಕನ್ನಡ"}
              onToggleVoiceLang={() => setVoiceLang((prev) => (prev === "en-IN" ? "kn-IN" : "en-IN"))}
              onCall={() => {
                if (isPaidPlan) setVoiceCallOpen(true);
                else openPlans("Live voice calls are included in every paid plan.");
              }}
              modelPill={
                <ModelPill
                  value={selectedModel}
                  label={MODES[selectedModel].label}
                  onSelect={selectMode}
                  options={modeOptions}
                  compact={bp === "mobile"}
                />
              }
            />
          </div>
          {wideDesk && messages.length > 0 && (() => {
            const lastAnswer = messages.map((m, i) => (m.role === "assistant" ? i : -1)).filter((i) => i > 0).pop();
            const topic = [...messages].reverse().find((m) => m.role === "assistant" && m.topic)?.topic || "";
            return (
              <ContextPanel
                streak={streakData.current}
                usage={isGuest ? { ...usageCardFor(selectedModel), modelLabel: "Free" } : usageCardFor(selectedModel)}
                subjectLabel={currentSubject.label}
                topic={topic}
                onGo={goTo}
                onFormula={(f) => { setFormulaPucYear(f.year); setFormulaChapter(f.chapter); setView("formulas"); }}
                canPractice={!loading && lastAnswer != null && Boolean(messages[lastAnswer]?.body)}
                onPractice={() => askFollowUp(lastAnswer, "practice")}
              />
            );
          })()}
          </div>
          )}

          {/* Study With Me card */}
          {view === "studywithme" && (() => {
            const daysSinceGenerated = studyPlanGeneratedAt ? Math.floor((Date.now() - studyPlanGeneratedAt) / 86400000) + 1 : 1;
            const todaysPlanDay = studyPlan.find((d) => d.day === daysSinceGenerated) || studyPlan[0];
            const suggestedTopic = todaysPlanDay?.tasks?.find((t, ti) => !studyPlanCompletedTasks[`${todaysPlanDay.day}-${ti}`]) || todaysPlanDay?.tasks?.[0] || "";
            const mission = todaysPlanDay && suggestedTopic
              ? { subject: todaysPlanDay.subject, subjectId: SUBJECTS.find((x) => x.label === todaysPlanDay.subject)?.id, topic: suggestedTopic }
              : null;
            const focus = studySession.status === "active";
            return (
              <div style={focus ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } : bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8, display: "flex", flexDirection: "column" }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}
              >
                <StudyWithMe
                  bp={bp}
                  session={studySession}
                  subjects={SUBJECTS}
                  mission={mission}
                  streak={streakData.current}
                  onSession={(patch) => setStudySession((prev) => ({ ...prev, ...patch }))}
                  onStart={startStudySession}
                  onPause={() => setStudySession((prev) => ({ ...prev, paused: !prev.paused }))}
                  onEnd={() => { if (window.confirm("End this focus session early? It won't count towards your XP.")) resetStudySession(); }}
                  onReset={resetStudySession}
                  onAsk={() => {
                    const subjectMeta = SUBJECTS.find((x) => x.id === studySession.subjectId) || SUBJECTS[1];
                    setInput(studySession.topic ? `I need help with ${studySession.topic}` : "I need help with what I'm studying right now.");
                    if (subjectMeta.id !== "general") setSubject(subjectMeta.id);
                    setView("doubt");
                  }}
                  onClose={() => setView("lectures")}
                />
              </div>
            );
          })()}

          {/* Voice Viva card */}
          {view === "voiceviva" && (
            <div
              style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}
            >
              <VoiceViva
                subjects={SUBJECTS}
                setup={vivaSetup}
                onSetup={(patch) => setVivaSetup((prev) => ({ ...prev, ...patch }))}
                purposes={VIVA_PURPOSES}
                canCall={!isGuest && remainingOf("viva") > 0}
                onStart={() => {
                  if (canUse("viva")) setVivaCallOpen(true);
                }}
              />
            </div>
          )}

          {/* Mock Test card */}
          {view === "ailecture" && (
            <AiLecture
              bp={bp}
              subject={currentSubject}
              subjects={SUBJECTS}
              onSubject={chooseSubject}
              isGeneral={subject === "general"}
              exam={exam}
              onAsk={(text) => { startNewChat(); setInput(text); setView("doubt"); }}
              onLocked={() => onExitGuest("choice")}
            />
          )}

          {(view === "mocktest" || view === "chaptertest") && (
            <div
              style={bp === "mobile"
                ? { flex: 1, display: "flex", flexDirection: "column", minHeight: 0, overflowY: mockTest.status === "active" ? "hidden" : "auto" }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, display: "flex", flexDirection: "column", minHeight: 0, overflowY: mockTest.status === "active" ? "hidden" : "auto" }}
            >
              <MockTest
                variant={view === "chaptertest" ? "chapter" : "daily"}
                bp={bp}
                isGeneral={subject === "general"}
                subjects={SUBJECTS}
                onSubject={chooseSubject}
                subjectLabel={currentSubject.label}
                subjectId={subject}
                exam={exam}
                exams={EXAMS}
                onExam={setExam}
                test={mockTest}
                history={mockTestHistory}
                syllabus={PUC_SYLLABUS[currentSubject.label] || {}}
                onCount={(n) => setMockTest((prev) => ({ ...prev, count: n }))}
                onStart={() => startMockTest()}
                onStartChapter={(chapter, puc, count) => startMockTest({ chapter, puc, count })}
                freshLeft={!isGuest && featureLimit(currentPlan, "mockTestLive") > 0 ? remainingOf("mockTestLive") : null}
                onFresh={() => startMockTest({ fresh: true })}
                onSelect={selectMockAnswer}
                onJump={(idx) => setMockTest((prev) => ({ ...prev, currentIndex: Math.max(0, Math.min(prev.questions.length - 1, idx)) }))}
                onFinish={finishMockTest}
                onQuit={() => { if (window.confirm("Quit this test? Your answers won't be saved.")) resetMockTest(); }}
                onReset={resetMockTest}
                onRetryChapter={() => startMockTest({ chapter: mockTest.chapter, puc: mockTest.puc, count: mockTest.count })}
                onPractise={(topics) => {
                  startNewChat();
                  setInput(`Give me 5 ${exam}-level ${currentSubject.label} practice questions on ${topics.join(", ")}, with the answers and a short solution for each.`);
                  setView("doubt");
                }}
              />
            </div>
          )}

          {view === "topics" && (
            <div style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}>
              <ImportantTopics
                subjects={SUBJECTS}
                subjectId={subject}
                onSubject={chooseSubject}
                subjectLabel={currentSubject.label}
                exam={exam}
                pucYear={pucYear}
                onPucYear={setPucYear}
                state={topicsState}
                onGenerate={generateTopics}
                onReset={() => setTopicsState({ status: "setup", list: [] })}
                onPractise={(chapter, questions) => {
                  startNewChat();
                  setInput(`Help me practise ${currentSubject.label} — ${chapter}. Here are the questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}\nGive me a hint for each first, then the full solution when I ask.`);
                  setView("doubt");
                }}
                onWatch={() => setView("ailecture")}
              />
            </div>
          )}

          {view === "pyq" && (
            <div
              style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}
            >
              <PyqBank
                isGeneral={subject === "general"}
                subjects={SUBJECTS}
                onSubject={chooseSubject}
                subjectLabel={currentSubject.label}
                exam={exam}
                exams={EXAMS}
                onExam={setExam}
                step={pyqStep}
                setStep={setPyqStep}
                browseMode={pyqBrowseMode}
                setBrowseMode={setPyqBrowseMode}
                pucYear={pucYear}
                setPucYear={setPucYear}
                chapters={PUC_SYLLABUS[currentSubject.label]?.[pucYear] || []}
                onGenerate={generatePyq}
                selection={pyqSelection}
                selectionType={pyqSelectionType}
                setNumber={pyqSetNumber}
                onSelectSet={selectPyqSet}
                pdfCatalog={pyqPdfCatalog?.[exam] || (pyqPdfCatalog ? {} : null)}
                hasPaper={(year, set) => {
                  if (pyqBrowseMode === "pdf") {
                    const sets = pyqPdfCatalog?.[exam]?.[year]?.sets || {};
                    return set ? Boolean(sets[set]?.langs?.length) : Object.keys(sets).length > 0;
                  }
                  const sets = pyqPaperSets(year);
                  return set ? Boolean(sets[set]) : Object.keys(sets).length > 0;
                }}
                paperSets={pyqQCatalog ? pyqPaperSets : null}
                list={pyqList}
                expanded={expandedPyqIndex}
                setExpanded={setExpandedPyqIndex}
                onAsk={(q) => {
                  startNewChat();
                  const kind = q.type === "multi" ? "\n(One or more options are correct.)" : q.type === "numeric" ? "\n(The answer is a number.)" : "";
                  setInput(`${q.question}${q.options?.length ? `\n${q.options.map((o, oi) => `${"ABCDEF"[oi]}) ${o}`).join("\n")}` : ""}${kind}`);
                  setView("doubt");
                }}
              />
            </div>
          )}

          {view === "tricks" && (
            <Tricks
              subjectLabel={currentSubject.label}
              exam={exam}
              bp={bp}
              uid={user?.uid || null}
              askAi={askAi}
              seedQuestion={trickSeed}
            />
          )}

          {view === "formulas" && (
            <div style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}>
              <FormulaBank
                bp={bp}
                subjects={SUBJECTS}
                subjectId={subject}
                onSubject={setSubject}
                subjectLabel={currentSubject.label}
                pucYear={formulaPucYear}
                onPucYear={setFormulaPucYear}
                chapter={formulaChapter}
                onChapter={setFormulaChapter}
              />
            </div>
          )}

          {view === "battle" && (
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8, paddingTop: bp === "mobile" ? 0 : 8 }}>
              <BattlePage exam={exam} isGuest={isGuest} onSignIn={() => onExitGuest("choice")} onResult={(r) => recordActivity("battle", r)} />
            </div>
          )}

          {view === "rankpredictor" && (
            <div
              style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}
            >
              <RankPredictor
                exam={exam}
                exams={EXAMS}
                onExam={setExam}
                marks={rankMarksInput}
                onMarks={setRankMarksInput}
                puc={rankPucInput}
                onPuc={setRankPucInput}
              />
            </div>
          )}

          {view === "revision" && (
            <div style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}>
              <Revision due={analyzeTopicRecency()} onRevise={startRecallCheck} />
            </div>
          )}

          {view === "studyplan" && (() => {
            const weak = analyzeWeakTopics();
            const top = Object.entries(weak).sort((x, y) => (y[1][0]?.count || 0) - (x[1][0]?.count || 0))[0];
            const focus = top && top[1][0] ? { subject: top[0], topic: top[1][0].topic } : null;
            return (
              <div style={bp === "mobile"
                ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
                : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${T.rule}`, padding: 24, minHeight: 0, overflowY: "auto" }}
              >
                <StudyPlan
                  bp={bp}
                  exam={exam}
                  step={studyPlanStep}
                  examDate={studyExamDate}
                  onExamDate={setStudyExamDate}
                  onContinue={() => {
                    localStorage.setItem("ibuddie_exam_date", studyExamDate);
                    if (user?.uid) {
                      setDoc(doc(db, "users", user.uid, "studyPlan", "current"), { examDate: studyExamDate }, { merge: true }).catch((e) =>
                        console.error("Failed to save exam date to Firestore:", e)
                      );
                    }
                    setStudyPlanStep("analysis");
                  }}
                  onChangeDate={() => {
                    if (studyPlanStep === "plan") {
                      if (!window.confirm("Change your exam date? This clears your current plan and its ticks.")) return;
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
                    } else {
                      localStorage.removeItem("ibuddie_exam_date");
                      setStudyExamDate("");
                      setStudyPlanStep("setup");
                    }
                  }}
                  plan={studyPlan}
                  generatedAt={studyPlanGeneratedAt}
                  completed={studyPlanCompletedTasks}
                  onToggle={toggleStudyTaskComplete}
                  selectedDay={selectedStudyDay}
                  onSelectDay={setSelectedStudyDay}
                  weakTopics={weak}
                  onGenerate={generateStudyPlan}
                  focus={focus}
                  onFocus={() => {
                    const subj = SUBJECTS.find((x) => x.label === focus.subject);
                    if (subj) setSubject(subj.id);
                    startNewChat();
                    setInput(`Can you help me understand ${focus.topic}?`);
                    setView("doubt");
                  }}
                  onOpen={(target, task) => {
                    if (target) { setView(target); return; }
                    startNewChat();
                    setInput(`Help me with today's study task: ${task}`);
                    setView("doubt");
                  }}
                  session={studySession}
                  revisionDue={bp === "laptop" ? analyzeTopicRecency().length : 0}
                  onGo={setView}
                />
              </div>
            );
          })()}

          {/* Achievements modal */}
          {achievementsOpen && (
            <div
              onClick={() => setAchievementsOpen(false)}
              style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}
            >
              <div onClick={(e) => e.stopPropagation()} style={{ background: T.card, borderRadius: 18, padding: 24, width: 380, maxHeight: "85vh", overflowY: "auto" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: T.ink }}>Your Progress</div>
                  <XCircle size={18} color={T.ink3} style={{ cursor: "pointer" }} onClick={() => setAchievementsOpen(false)} />
                </div>

                <div style={{ display: "flex", gap: 10, marginBottom: 22 }}>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: "#FFF4E9" }}>
                    <Flame size={20} color="#D9720D" fill="#D9720D" style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: T.ink }}><CountUp value={streakData.current} /></div>
                    <div style={{ fontSize: 10, color: T.ink3 }}>Day Streak</div>
                  </div>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: T.sunk }}>
                    <Award size={20} color={T.goldDark} style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: T.ink }}>{streakData.longest}</div>
                    <div style={{ fontSize: 10, color: T.ink3 }}>Best Streak</div>
                  </div>
                  <div style={{ flex: 1, textAlign: "center", padding: "14px 8px", borderRadius: 12, background: "#EBF3EE" }}>
                    <Sparkles size={20} color={T.green} style={{ marginBottom: 4 }} />
                    <div style={{ fontSize: 18, fontWeight: 800, color: T.ink }}><CountUp value={xp} /></div>
                    <div style={{ fontSize: 10, color: T.ink3 }}>Total XP</div>
                  </div>
                </div>

                <div style={{ fontSize: 12, fontWeight: 700, color: T.ink3, textTransform: "uppercase", letterSpacing: "0.03em", marginBottom: 12 }}>
                  Badges ({badges.length}/{BADGE_DEFS.length})
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {BADGE_DEFS.map((b, bi) => {
                    const earned = badges.includes(b.id);
                    return (
                      <div key={b.id} className={earned ? "ib-coin" : undefined} style={{ animationDelay: `${0.15 + bi * 0.06}s`, padding: "12px 10px", borderRadius: 10, border: `1px solid ${T.rule}`, background: earned ? `${T.gold}0D` : T.paper, textAlign: "center", opacity: earned ? 1 : 0.5 }}>
                        <div style={{ display: "inline-block", fontSize: 22, marginBottom: 4, filter: earned ? "none" : "grayscale(1)" }}>{b.emoji}</div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: T.ink }}>{b.label}</div>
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
              <div style={{ background: T.card, borderRadius: 18, padding: 24, width: 420, maxHeight: "85vh", overflowY: "auto" }}>
                {recallCheck.status === "loading" ? (
                  <div style={{ padding: "18px 0", color: T.ink3, fontSize: 13.5 }}>
                    <Skeleton lines={4} style={{ marginBottom: 16 }} />
                    <div style={{ textAlign: "center" }}>Building your recall check on {recallCheck.topic}…</div>
                  </div>
                ) : recallCheck.status === "active" ? (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: T.goldDark, textTransform: "uppercase" }}>{recallCheck.topic}</div>
                      <XCircle size={17} color={T.ink3} style={{ cursor: "pointer" }} onClick={() => setRecallCheck(null)} />
                    </div>
                    <div style={{ fontSize: 11.5, color: T.ink3, marginBottom: 16 }}>Question {recallCheck.currentIndex + 1} of {recallCheck.questions.length}</div>
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: T.ink, marginBottom: 16 }}>{recallCheck.questions[recallCheck.currentIndex].question}</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
                      {recallCheck.questions[recallCheck.currentIndex].options.map((opt, oi) => (
                        <div
                          key={oi}
                          onClick={() => answerRecallQuestion(oi)}
                          style={{
                            padding: "11px 14px", borderRadius: 10, cursor: "pointer", fontSize: 13,
                            border: recallCheck.answers[recallCheck.currentIndex] === oi ? `1.5px solid ${T.gold}` : `1px solid ${T.rule}`,
                            background: recallCheck.answers[recallCheck.currentIndex] === oi ? `${T.gold}14` : T.paper,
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
                        style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "none", background: recallCheck.answers[recallCheck.currentIndex] === undefined ? T.rule : ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: recallCheck.answers[recallCheck.currentIndex] === undefined ? "not-allowed" : "pointer" }}
                      >
                        Next
                      </button>
                    ) : (
                      <button
                        disabled={recallCheck.answers[recallCheck.currentIndex] === undefined}
                        onClick={finishRecallCheck}
                        style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "none", background: recallCheck.answers[recallCheck.currentIndex] === undefined ? T.rule : ACCENT, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: recallCheck.answers[recallCheck.currentIndex] === undefined ? "not-allowed" : "pointer" }}
                      >
                        Finish
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ textAlign: "center" }}>
                    <CheckCircle2 size={28} color={T.green} style={{ marginBottom: 10 }} />
                    <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, marginBottom: 4 }}>{recallCheck.score}/{recallCheck.questions.length} correct</div>
                    <div style={{ fontSize: 12.5, color: T.ink3, marginBottom: 18 }}>{recallCheck.topic} is refreshed — it'll come back around again in a few days.</div>
                    <button
                      onClick={() => setRecallCheck(null)}
                      style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: `1px solid ${T.rule}`, background: T.card, color: T.ink, fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Focus mode for class students: study hours, leaving the app, reasons (src/focus/) */}
          <FocusMode enabled={Boolean(user?.uid) && !isGuest} />

          {/* New badge toast */}
          {newBadgeToast && (
            <div className="ib-toast" role="status" style={{ position: "fixed", top: 24, left: "50%", transform: "translateX(-50%)", zIndex: 100, background: T.ink, color: "#fff", padding: "12px 22px", borderRadius: 999, display: "flex", alignItems: "center", gap: 10, boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
              <span className="ib-emoji-pop" style={{ fontSize: 20, display: "inline-block" }}>{newBadgeToast.emoji}</span>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{newBadgeToast.title || "Badge Earned!"}</div>
                <div style={{ fontSize: 11, color: "#D9C9AE" }}>{newBadgeToast.label}</div>
              </div>
            </div>
          )}

          {settingsOpen && (
            <SettingsPage
              onClose={() => { setSettingsOpen(false); setSettingsSection(null); }}
              isMobile={isMobile}
              theme={theme}
              setTheme={setTheme}
              user={user}
              isGuest={isGuest}
              onExitGuest={onExitGuest}
              onNameChange={onNameChange}
              currentPlan={currentPlan}
              isPaidPlan={isPaidPlan}
              plans={plans}
              subscription={activeSubscription(subscriptions)}
              initialSection={settingsSection}
              collegePlan={collegePlanOf(subscriptions)}
              seasonPass={subscriptions.season?.active && subscriptions.season.expiresAt > Date.now() ? subscriptions.season : null}
              trial={subscriptions.trial?.active && subscriptions.trial.expiresAt > Date.now() ? subscriptions.trial : null}
              collegeCode={collegeCode}
              onCollegePlan={(sub) => {
                setSubscriptions((prev) => ({ ...prev, college: sub }));
                setCollegeCode("");
                try { sessionStorage.removeItem("ibuddie-college-code"); } catch { /* private mode */ }
                refreshUsage();
              }}
              usageLine={usageLine}
              onOpenPlans={() => { setSettingsOpen(false); openPlans(); }}
              onCancelSubscription={handleCancelSubscription}
              cancelBusy={cancelBusy}
              streakData={streakData}
              xp={xp}
              badges={badges}
              onAchievements={() => { setSettingsOpen(false); setAchievementsOpen(true); }}
              exam={exam}
              setExam={setExam}
              exams={EXAMS}
              pucYear={pucYear}
              setPucYear={setPucYear}
              subject={subject}
              setSubject={setSubject}
              subjects={SUBJECTS}
              modes={MODES}
              modeOptions={modeOptions}
              selectedModel={selectedModel}
              setSelectedModel={(k) => {
                if (modeOptions.find((o) => o.key === k)?.locked) setSettingsOpen(false);
                selectMode(k);
              }}
              studyMinutes={studyMinutes}
              setStudyMinutes={(m) => {
                setStudyMinutes(m);
                writePref("ibuddie_study_minutes", m);
                setStudySession((prev) => (prev.status === "setup" ? { ...prev, durationMinutes: m } : prev));
              }}
              studyExamDate={studyExamDate}
              setStudyExamDate={(d) => {
                setStudyExamDate(d);
                writePref("ibuddie_exam_date", d);
                if (user?.uid) {
                  setDoc(doc(db, "users", user.uid, "studyPlan", "current"), { examDate: d }, { merge: true }).catch((e) =>
                    console.error("Failed to save exam date to Firestore:", e)
                  );
                }
              }}
              voiceLang={voiceLang}
              setVoiceLang={setVoiceLang}
              wakeWordEnabled={wakeWordEnabled}
              setWakeWordEnabled={setWakeWordEnabled}
              notices={notices}
              supportUnread={supportUnread}
              onReport={(kind) => { setSettingsOpen(false); setReportOpen(kind); }}
              onClearHistory={clearAllHistory}
              onLogout={() => { setSettingsOpen(false); onLogout && onLogout(); }}
            />
          )}

          {/* Guest limit prompt — shown once a guest's free Doubt Desk questions are gone.
              Not dismissable by clicking away: signing in is the only way on from here. */}
          {profileSetupOpen && !isGuest && (
            <ProfileSetup name={user?.name} exams={EXAMS} initial={{ pucYear, exam, college: collegeName }} onSave={saveProfile} />
          )}
          {guestLimitOpen && isGuest && (
            <div style={{ position: "fixed", inset: 0, background: "rgba(20,15,10,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }}>
              <div style={{ background: T.card, borderRadius: 18, padding: 26, width: 360 }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: T.ink, marginBottom: 6 }}>{GUEST_LIMIT_TITLE}</div>
                <div style={{ fontSize: 13.5, color: T.ink3, marginBottom: 20 }}>{GUEST_LIMIT_SUBTITLE}</div>

                <button
                  onClick={handleGuestGoogleSignIn}
                  disabled={guestGoogleBusy}
                  style={{
                    width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
                    padding: "12px 0", borderRadius: 12, border: `1px solid ${T.rule}`, background: T.card,
                    fontWeight: 600, fontSize: 14, color: T.ink, cursor: guestGoogleBusy ? "default" : "pointer", marginBottom: 10,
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
                  <div style={{ color: T.red, fontSize: 12.5, marginTop: 12, textAlign: "center" }}>{guestLimitError}</div>
                )}
              </div>
            </div>
          )}

          {/* Upgrade modal */}
          {trialWelcome && (
            <BottomSheet onClose={() => setTrialWelcome(null)} maxWidth={460}>
              <div style={{ textAlign: "center", padding: "4px 6px 6px" }}>
                <div style={{ fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.gold, marginBottom: 8 }}>Welcome gift</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: T.ink, marginBottom: 8 }}>
                  {planById(plans, trialWelcome.planId).name} is free for you until {new Date(trialWelcome.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}
                </div>
                <div style={{ fontSize: 14, color: T.ink2, lineHeight: 1.5, marginBottom: 16 }}>
                  Every {planById(plans, trialWelcome.planId).name} feature is unlocked. No payment, nothing to cancel. After that you'll be on Free unless you choose a plan.
                </div>
                <Button full onClick={() => setTrialWelcome(null)}>Start learning</Button>
              </div>
            </BottomSheet>
          )}

          {upgradeOpen && !IS_ANDROID_APP && (
            <PlansModal
              plans={plans}
              currentPlanId={currentPlan.id}
              reason={upgradeReason}
              busyPlan={upgradeBusy}
              onChoose={handleUpgrade}
              onClose={() => setUpgradeOpen(false)}
              sheet={bp === "mobile"}
              seasonCard={seasonSale && !(subscriptions.season?.active && subscriptions.season.expiresAt >= seasonSale.endsAt) && (
                <SeasonCard
                  season={seasonSale}
                  plans={plans}
                  monthly={(() => { const s = activeSubscription(subscriptions); return s?.subscriptionId ? planById(plans, s.planId) : null; })()}
                  busy={seasonBusy}
                  onBuy={handleSeasonPass}
                />
              )}
            />
          )}
        </div>
      </div>
      {studySession.status === "active" && view !== "studywithme" && (
        <div
          onClick={() => setView("studywithme")}
          style={{
            position: "fixed", zIndex: 50,
            // Top-right under the header, so it never covers the composer, tab bar or sidebar.
            top: bp === "mobile" ? "calc(env(safe-area-inset-top) + 62px)" : 64, right: bp === "mobile" ? 12 : 24,
            display: "flex", alignItems: "center", gap: 8,
            padding: "9px 16px", borderRadius: 999,
            background: ACCENT, color: "#fff", fontSize: 12.5, fontWeight: 700,
            boxShadow: "0 4px 14px rgba(0,0,0,0.18)", cursor: "pointer",
          }}
        >
          <Timer size={14} /> {formatStudyTimer(studySession.secondsLeft)}{studySession.paused ? " · paused" : ""} · Back to session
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
        aiMode={selectedModel === "mind" && featureLimit(currentPlan, "deepDoubt") === 0 ? "spark" : selectedModel}
        mode={vivaCallOpen ? "viva" : "chat"}
        vivaSubjectLabel={SUBJECTS.find((s) => s.id === vivaSetup.subjectId)?.label || "General Science"}
        vivaTopic={vivaSetup.topic}
        vivaPurpose={vivaSetup.purpose}
      />
    </div>
  );
}