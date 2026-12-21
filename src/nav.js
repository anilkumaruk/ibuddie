import {
  MessageSquare, Clipboard, SquarePlay, Book, User,
  ClipboardCheck, History, Calendar, ListChecks, FileQuestion, Mic, TrendingUp, Presentation, Timer,
  BookMarked, Sigma, Zap, Brain, Target, School, Crown, Settings, Swords,
} from "lucide-react";
import { IS_ANDROID_APP } from "./appMode.js";

// One config drives every navigation surface (REDESIGN_SPEC.md §3): the laptop sidebar, the
// tablet rail + list pane, the mobile tab bar and the mobile hub screens.
//
// Item kinds:
//   view   — a page; `key` is the app's view key (see VIEW_TO_PATH in App.jsx)
//   action — not a page; App decides what it does (history sheet, plans, settings)

const ALL_NAV = [
  {
    key: "ask", label: "Ask", icon: MessageSquare, hub: null,
    items: [
      { key: "doubt", label: "Doubt Desk", icon: ClipboardCheck, desc: "Ask any doubt, get a step-by-step answer" },
      { key: "history", label: "Chat history", icon: History, action: true, desc: "Your past doubts" },
    ],
  },
  {
    key: "practice", label: "Practice", icon: Clipboard, hub: "practice",
    items: [
      { key: "mocktest", label: "Daily Mock Test", icon: Calendar, desc: "A timed full-syllabus test, marked like your exam" },
      { key: "chaptertest", label: "Chapter Tests", icon: ListChecks, desc: "Exam-level tests on one chapter at a time" },
      { key: "battle", label: "Battles", icon: Swords, desc: "Quiz a friend or your class, live" },
      { key: "pyq", label: "PYQ Bank", icon: FileQuestion, desc: "Previous years' papers, solved" },
      { key: "voiceviva", label: "Voice Viva", icon: Mic, desc: "Speak your answers, get feedback" },
      { key: "rankpredictor", label: "Rank Predictor", icon: TrendingUp, desc: "Estimate your rank from a score" },
    ],
  },
  {
    key: "lectures", label: "Lectures", icon: SquarePlay, hub: "lectures",
    items: [
      { key: "ailecture", label: "AI Lecture", icon: Presentation, desc: "Video lessons, chapter by chapter" },
      { key: "studywithme", label: "Study With Me", icon: Timer, desc: "Focus timer for a study session" },
    ],
  },
  {
    key: "topics", label: "Topics", icon: Book, hub: "topicshub",
    items: [
      { key: "topics", label: "Important Topics", icon: BookMarked, desc: "High-weightage chapters to focus on" },
      { key: "formulas", label: "Formula Bank", icon: Sigma, desc: "Every formula, by chapter" },
      { key: "tricks", label: "Tricks & Shortcuts", icon: Zap, desc: "Solve questions in seconds" },
      { key: "revision", label: "Revision Reminders", icon: Brain, desc: "Topics due for revision" },
    ],
  },
  {
    key: "me", label: "Me", icon: User, hub: "me",
    items: [
      { key: "studyplan", label: "Study Plan", icon: Target, desc: "Your plan for each day" },
      { key: "college", label: "My College", icon: School, desc: "Your class, teachers and notices" },
      { key: "plans", label: "Plans", icon: Crown, action: true, desc: "Your plan and upgrades" },
      { key: "settings", label: "Settings", icon: Settings, action: true, desc: "Profile, exam, voice and more" },
    ],
  },
];

// No "Plans" in the Android app: it doesn't sell plans (see appMode.js).
export const NAV = IS_ANDROID_APP
  ? ALL_NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.key !== "plans") }))
  : ALL_NAV;

// Mobile bottom tab bar height, excluding the iPhone home-indicator inset.
export const TAB_BAR_HEIGHT = 60;

// Hub pages (the landing page of each tab other than Ask).
export const HUB_VIEWS = NAV.filter((g) => g.hub).map((g) => g.hub);

// The tab a view belongs to: a hub, or any page inside the group.
export function groupOf(view) {
  return (NAV.find((g) => g.hub === view || g.items.some((i) => !i.action && i.key === view)) || NAV[0]).key;
}

export function itemLabel(view) {
  const hubGroup = NAV.find((g) => g.hub === view);
  if (hubGroup) return hubGroup.label;
  for (const g of NAV) {
    const item = g.items.find((i) => !i.action && i.key === view);
    if (item) return item.label;
  }
  return "";
}
