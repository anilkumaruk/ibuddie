import { useEffect, useState } from "react";
import { BrandIcon, Wordmark } from "./brand.jsx";
import { useBackToClose } from "./useBackToClose.js";
import {
  LayoutGrid, User, GraduationCap, Palette, Bell, BrainCircuit, BookOpen, Target, AudioLines, CreditCard,
  ShieldCheck, CircleHelp, Sparkles, Sun, Moon, X, Crown, ChevronRight, Flame, Trophy, Zap, LogOut, Trash2,
  MessageSquareWarning, Inbox, Check, School, MessageCircle, Mail,
} from "lucide-react";
import { updateProfile } from "firebase/auth";
import { auth } from "./Login.jsx";
import { cleanName, NAME_MAX } from "../lib/userName.js";
import { NoticeCard } from "./NoticeBanner.jsx";
import { callCollege } from "./collegeApi.js";
import { IS_ANDROID_APP } from "./appMode.js";
import { authHeaders } from "./apiAuth.js";
import { contactVCard, SAY_HI_URL, SENDER } from "../lib/whatsapp.js";

// Full-screen Settings: a section list on the left, the chosen section on the right. Every
// control here changes the real app setting straight away (there's no separate Save step).
// Follows the app theme; the Light/Dark switch in the header flips it.

const PALETTES = {
  dark: {
    bg: "#11131A", side: "#161922", panel: "#1B1E29", inset: "#222634", border: "#2A2E3B",
    text: "#ECECF2", muted: "#9A9DB0", accent: "#9B7BF5", accentSoft: "#2C2545", accentText: "#C9B8FF",
    button: "#ECECEC", buttonText: "#17140F", danger: "#F08A8A", ok: "#6FCF97",
  },
  light: {
    bg: "#F6F5F1", side: "#FFFFFF", panel: "#FFFFFF", inset: "#F6F4EE", border: "#E4E2DA",
    text: "#2B2018", muted: "#8C7D6B", accent: "#6B46C1", accentSoft: "#6B46C114", accentText: "#5A36B0",
    button: "#17140F", buttonText: "#FFFFFF", danger: "#B23B3B", ok: "#2F6B4A",
  },
};

const SECTIONS = [
  { group: "General", items: [
    { key: "overview", label: "Overview", icon: LayoutGrid },
    { key: "profile", label: "Personal Profile", icon: User },
    { key: "academic", label: "Academic Preferences", icon: GraduationCap },
    { key: "appearance", label: "Appearance", icon: Palette },
    { key: "notifications", label: "Notifications", icon: Bell },
  ] },
  { group: "Learning", items: [
    { key: "ai", label: "AI Assistant", icon: BrainCircuit },
    { key: "study", label: "Study Preferences", icon: BookOpen },
    { key: "exam", label: "Exam Preparation", icon: Target },
    { key: "voice", label: "Voice & Language", icon: AudioLines },
  ] },
  { group: "Account", items: [
    { key: "billing", label: IS_ANDROID_APP ? "Your plan" : "Subscription & Billing", icon: CreditCard },
    { key: "privacy", label: "Privacy & Security", icon: ShieldCheck },
    { key: "help", label: "Help & Support", icon: CircleHelp },
  ] },
];
const ALL = SECTIONS.flatMap((g) => g.items);
const SUBTITLES = {
  overview: "Your plan, progress and shortcuts",
  profile: "How you're signed in",
  academic: "Your exam, PUC year and default subject",
  appearance: "How iBuddie looks",
  notifications: "Announcements and replies from the iBuddie team",
  ai: "Which AI answers your doubts",
  study: "Defaults for focus sessions",
  exam: "Your exam date and countdown",
  voice: "Voice input, read-aloud and calls",
  billing: "Manage your learning plan",
  privacy: "Your data on this account",
  help: "Report a problem or check replies",
};

export default function SettingsPage(props) {
  const { theme, setTheme, user, isGuest, onClose, isMobile } = props;
  const [section, setSection] = useState(props.initialSection || "overview");
  useBackToClose(true, onClose); // the phone's Back button closes Settings
  const c = PALETTES[theme === "dark" ? "dark" : "light"];
  const current = ALL.find((s) => s.key === section) || ALL[0];
  const Body = BODIES[current.key];

  return (
    <div className="ib-backdrop" style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(10,10,14,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: isMobile ? 0 : 20 }} onClick={onClose}>
      <style>{`.ib-set-nav:hover { background: ${c.inset}; } .ib-set-row:hover { background: ${c.inset}; }`}</style>
      <div
        className="ib-pop"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(1060px, 100%)", height: isMobile ? "100%" : "min(760px, 100%)", background: c.bg, color: c.text, borderRadius: isMobile ? 0 : 22, border: isMobile ? "none" : `1px solid ${c.border}`, display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: "'Inter', system-ui, sans-serif", boxShadow: "0 24px 60px rgba(0,0,0,0.35)" }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: `1px solid ${c.border}`, background: c.side }}>
          <BrandIcon size={34} />
          <Wordmark height={22} onDark={theme === "dark"} />
          <span style={{ fontSize: 12, fontWeight: 600, color: c.accentText, background: c.accentSoft, borderRadius: 999, padding: "3px 10px" }}>AI Learning</span>
          <div style={{ flex: 1 }} />
          {!isMobile && <span style={{ fontSize: 12.5, color: c.muted }}>Student workspace</span>}
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            style={{ display: "flex", alignItems: "center", gap: 6, border: `1px solid ${c.border}`, background: "transparent", color: c.text, borderRadius: 999, padding: "6px 12px", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}
            title="Switch light / dark"
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />} {theme === "dark" ? "Light" : "Dark"}
          </button>
          <button onClick={onClose} aria-label="Close settings" style={{ border: "none", background: "transparent", color: c.muted, cursor: "pointer", padding: 4, display: "flex" }}><X size={20} /></button>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: isMobile ? "column" : "row", minHeight: 0 }}>
          {/* Section list */}
          {isMobile ? (
            <div style={{ display: "flex", gap: 6, overflowX: "auto", padding: "10px 12px", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
              {ALL.map((s) => (
                <button key={s.key} onClick={() => setSection(s.key)} style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 999, border: `1px solid ${section === s.key ? c.accent : c.border}`, background: section === s.key ? c.accentSoft : "transparent", color: section === s.key ? c.accentText : c.text, fontSize: 12.5, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>
                  <s.icon size={14} /> {s.label}
                </button>
              ))}
            </div>
          ) : (
            <div style={{ width: 270, flexShrink: 0, background: c.side, borderRight: `1px solid ${c.border}`, padding: "16px 12px", display: "flex", flexDirection: "column", overflowY: "auto" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: c.muted, letterSpacing: "0.06em", padding: "0 10px 8px" }}>WORKSPACE</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 10px 14px" }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: c.accentSoft, color: c.accentText, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 17 }}>
                  {(user?.name || "?").trim().charAt(0).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.name || "Student"}</div>
                  <div style={{ fontSize: 12, color: c.muted }}>{isGuest ? "Guest session" : `${props.currentPlan?.name || "Free"} plan`}</div>
                </div>
              </div>
              {SECTIONS.map((g) => (
                <div key={g.group} style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: c.muted, letterSpacing: "0.06em", padding: "8px 10px 6px" }}>{g.group.toUpperCase()}</div>
                  {g.items.map((s) => {
                    const on = section === s.key;
                    return (
                      <button
                        key={s.key}
                        className={on ? "" : "ib-set-nav"}
                        onClick={() => setSection(s.key)}
                        style={{ width: "100%", display: "flex", alignItems: "center", gap: 11, padding: "10px 10px", borderRadius: 10, border: "none", background: on ? c.accentSoft : "transparent", color: on ? c.accentText : c.text, fontSize: 13.5, fontWeight: on ? 700 : 500, cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
                      >
                        <s.icon size={16} /> {s.label}
                        {s.key === "help" && props.supportUnread && <span style={{ marginLeft: "auto", width: 8, height: 8, borderRadius: "50%", background: c.accent }} />}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div style={{ flex: 1 }} />
              <div style={{ background: c.accentSoft, borderRadius: 12, padding: 12, marginTop: 8 }}>
                <Sparkles size={16} color={c.accentText} />
                <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 6 }}>Learn smarter</div>
                <div style={{ fontSize: 11.5, color: c.muted, marginTop: 2 }}>Make every study session count.</div>
              </div>
            </div>
          )}

          {/* Section */}
          <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? 16 : "22px 26px", minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: c.muted, letterSpacing: "0.04em", marginBottom: 6 }}>SETTINGS / {current.label.toUpperCase()}</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{current.label}</div>
            <div style={{ fontSize: 13.5, color: c.muted, marginTop: 3, marginBottom: 18 }}>{SUBTITLES[current.key]}</div>
            <Body {...props} c={c} go={setSection} />
            <div style={{ fontSize: 11.5, color: c.muted, marginTop: 16 }}>Changes are saved as soon as you make them.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- building blocks --------------------------------------------------------------------

function Card({ c, icon: Icon, title, children, desc }) {
  return (
    <div style={{ background: c.panel, border: `1px solid ${c.border}`, borderRadius: 16, padding: 18, marginBottom: 14 }}>
      {Icon && <Icon size={20} color={c.accent} style={{ marginBottom: 10 }} />}
      {title && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: desc ? 4 : 12 }}>{title}</div>}
      {desc && <div style={{ fontSize: 13, color: c.muted, marginBottom: 14 }}>{desc}</div>}
      {children}
    </div>
  );
}

function Row({ c, label, hint, children, onClick }) {
  return (
    <div className={onClick ? "ib-set-row" : ""} onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 4px", borderTop: `1px solid ${c.border}`, cursor: onClick ? "pointer" : "default", borderRadius: 6 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
        {hint && <div style={{ fontSize: 12, color: c.muted, marginTop: 2 }}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ c, on, onChange, label }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} style={{ width: 42, height: 24, borderRadius: 999, border: "none", cursor: "pointer", position: "relative", background: on ? c.accent : c.border, flexShrink: 0 }}>
      <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 18, height: 18, borderRadius: "50%", background: "#FFFFFF", transition: "left 0.15s" }} />
    </button>
  );
}

function Choice({ c, options, value, onChange }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} onClick={() => onChange(o.value)} disabled={o.disabled} title={o.title}
            style={{ padding: "7px 13px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, fontFamily: "inherit", cursor: o.disabled ? "not-allowed" : "pointer", opacity: o.disabled ? 0.5 : 1, border: `1px solid ${on ? c.accent : c.border}`, background: on ? c.accentSoft : "transparent", color: on ? c.accentText : c.text, display: "flex", alignItems: "center", gap: 5 }}>
            {on && <Check size={12} />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

function Btn({ c, children, onClick, variant = "primary", disabled }) {
  const styles = {
    primary: { background: c.button, color: c.buttonText, border: "none" },
    secondary: { background: "transparent", color: c.text, border: `1px solid ${c.border}` },
    danger: { background: "transparent", color: c.danger, border: `1px solid ${c.border}` },
  }[variant];
  return (
    <button onClick={onClick} disabled={disabled} style={{ ...styles, padding: "11px 16px", borderRadius: 999, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
      {children}
    </button>
  );
}

function Stat({ c, icon: Icon, label, value }) {
  return (
    <div style={{ background: c.inset, borderRadius: 12, padding: 12, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: c.muted }}><Icon size={13} /> {label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function PlanBox({ c, plan, note }) {
  return (
    <div style={{ background: c.accentSoft, borderRadius: 14, padding: 16, marginBottom: 14 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: c.accentText, background: c.accentSoft, border: `1px solid ${c.accent}55`, borderRadius: 999, padding: "2px 10px" }}>Current plan</span>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 10 }}>
        <span style={{ fontSize: 24, fontWeight: 800 }}>{plan.name}</span>
        {plan.price > 0 && !IS_ANDROID_APP && <span style={{ fontSize: 13, color: c.muted }}>₹{plan.price}/month</span>}
      </div>
      <div style={{ fontSize: 13, color: c.muted, marginTop: 4 }}>{note}</div>
    </div>
  );
}

const fmtDate = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// ---- sections ---------------------------------------------------------------------------

function Overview({ c, go, currentPlan, streakData, xp, badges, usageLine, onAchievements }) {
  return (
    <>
      <Card c={c}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
          <Stat c={c} icon={Crown} label="Plan" value={currentPlan.name} />
          <Stat c={c} icon={Flame} label="Day streak" value={streakData?.current || 0} />
          <Stat c={c} icon={Zap} label="XP" value={xp || 0} />
          <Stat c={c} icon={Trophy} label="Badges" value={badges?.length || 0} />
        </div>
        <div style={{ fontSize: 12.5, color: c.muted, marginTop: 12 }}>
          {usageLine}
        </div>
      </Card>
      <Card c={c} title="Shortcuts">
        {[
          ["billing", IS_ANDROID_APP ? "Your plan" : "Subscription & Billing", `You're on ${currentPlan.name}`],
          ["academic", "Academic Preferences", "Exam, PUC year and subject"],
          ["voice", "Voice & Language", "Voice input and read-aloud"],
          ["help", "Help & Support", "Report a problem"],
        ].map(([k, label, hint]) => (
          <Row key={k} c={c} label={label} hint={hint} onClick={() => go(k)}><ChevronRight size={16} color={c.muted} /></Row>
        ))}
        <Row c={c} label="Achievements" hint="Your streaks and badges" onClick={onAchievements}><ChevronRight size={16} color={c.muted} /></Row>
      </Card>
    </>
  );
}

// The student's name, saved as their Firebase Auth display name. Email and phone sign-ups
// start without one, so this is where they add it (the app never greets them by email).
function NameEditor({ c, user, onNameChange }) {
  const [value, setValue] = useState(user?.name || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const next = cleanName(value);
  const changed = next !== (user?.name || "");
  async function save() {
    const fb = auth.currentUser;
    if (!fb || !next || !changed) return;
    setBusy(true);
    setMsg(null);
    try {
      await updateProfile(fb, { displayName: next });
      onNameChange?.(next);
      setValue(next);
      setMsg({ ok: true, text: "Saved." });
    } catch (e) {
      console.error("Name update failed:", e);
      setMsg({ ok: false, text: "Couldn't save your name. Please try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ padding: "12px 4px", borderTop: `1px solid ${c.border}` }}>
      <div style={{ fontSize: 14, fontWeight: 600 }}>Name</div>
      <div style={{ fontSize: 12, color: c.muted, marginTop: 2, marginBottom: 8 }}>{user?.name ? "What iBuddie calls you." : "Add your name so iBuddie can greet you."}</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={value} onChange={(e) => { setValue(e.target.value); setMsg(null); }} placeholder="Your name" maxLength={NAME_MAX} disabled={busy} autoComplete="name"
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
          style={{ flex: "1 1 180px", padding: "11px 14px", borderRadius: 10, border: `1px solid ${c.border}`, background: c.inset, color: c.text, fontSize: 15, fontFamily: "inherit" }} />
        <Btn c={c} onClick={save} disabled={busy || !next || !changed}>{busy ? "Saving…" : "Save"}</Btn>
      </div>
      {value.trim() && !next && <div style={{ fontSize: 12.5, color: c.danger, marginTop: 8 }}>Please enter your name, not an email or phone number.</div>}
      {msg && <div style={{ fontSize: 12.5, color: msg.ok ? c.ok : c.danger, marginTop: 8 }}>{msg.text}</div>}
    </div>
  );
}

function Profile({ c, user, isGuest, onExitGuest, onNameChange }) {
  const fb = auth.currentUser;
  const provider = isGuest ? "Guest" : fb?.providerData?.[0]?.providerId === "google.com" ? "Google" : fb?.phoneNumber ? "Phone number" : fb?.email ? "Email" : "—";
  return (
    <Card c={c} icon={User} title="Personal profile" desc={isGuest ? "You're using iBuddie as a guest. Sign in to keep your chats, streaks and plan." : "Your name, and how you sign in."}>
      {isGuest ? <Row c={c} label="Name" hint={user?.name || "—"} /> : <NameEditor c={c} user={user} onNameChange={onNameChange} />}
      {fb?.email && <Row c={c} label="Email" hint={fb.email} />}
      {fb?.phoneNumber && <Row c={c} label="Phone" hint={fb.phoneNumber} />}
      <Row c={c} label="Signed in with" hint={provider} />
      {fb?.metadata?.creationTime && !isGuest && <Row c={c} label="Member since" hint={fmtDate(Date.parse(fb.metadata.creationTime))} />}
      {isGuest && onExitGuest && <div style={{ marginTop: 12 }}><Btn c={c} onClick={onExitGuest}>Sign in to save your progress</Btn></div>}
    </Card>
  );
}

function Academic({ c, exam, setExam, exams, pucYear, setPucYear, subject, setSubject, subjects }) {
  return (
    <Card c={c} icon={GraduationCap} title="Academic preferences" desc="Questions, mock tests and lectures are tuned to these.">
      <Row c={c} label="Target exam" hint="Used by the Doubt Desk, Mock Test, PYQ Bank and notices" />
      <Choice c={c} value={exam} onChange={setExam} options={exams.map((e) => ({ value: e, label: e }))} />
      <div style={{ height: 14 }} />
      <Row c={c} label="PUC year" hint="Default year for chapters, PYQs and formulas" />
      <Choice c={c} value={pucYear} onChange={setPucYear} options={[{ value: "1st", label: "1st PUC" }, { value: "2nd", label: "2nd PUC" }]} />
      <div style={{ height: 14 }} />
      <Row c={c} label="Subject" hint="The subject the app opens on" />
      <Choice c={c} value={subject} onChange={setSubject} options={subjects.map((s) => ({ value: s.id, label: s.label }))} />
    </Card>
  );
}

function Appearance({ c, theme, setTheme }) {
  return (
    <Card c={c} icon={Palette} title="Appearance" desc="Dark mode applies to the navigation and Settings. More of the app will follow.">
      <Choice c={c} value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
    </Card>
  );
}

function Notifications({ c, notices, supportUnread, onReport, isGuest }) {
  return (
    <>
      {!isGuest && <WhatsAppUpdates c={c} />}
      {!isGuest && <EmailUpdates c={c} />}
      <Card c={c} icon={Bell} title="Announcements" desc={notices.length ? "What the iBuddie team is telling students right now." : "No announcements right now."}>
        {notices.map((n) => <div key={n.id} style={{ marginBottom: 8 }}><NoticeCard notice={n} compact /></div>)}
      </Card>
      <Card c={c} icon={Inbox} title="Replies from the team">
        <Row c={c} label="My reports" hint={supportUnread ? "You have a new reply" : "Problems you reported and our replies"} onClick={() => onReport("mine")}>
          {supportUnread && <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.accent }} />}
          <ChevronRight size={16} color={c.muted} />
        </Row>
      </Card>
    </>
  );
}

// modeOptions: [{ key, label, note, locked }] — built in App from the server's usage meters.
function AiAssistant({ c, modeOptions, selectedModel, setSelectedModel }) {
  return (
    <Card c={c} icon={BrainCircuit} title="Default answer mode" desc="How iBuddie answers your doubts. Your plan sets how many you get.">
      {modeOptions.map((o) => (
        <Row key={o.key} c={c} label={o.label} hint={o.note} onClick={() => setSelectedModel(o.key)}>
          {selectedModel === o.key ? <Check size={17} color={c.accent} /> : o.locked ? <Crown size={15} color={c.muted} /> : null}
        </Row>
      ))}
    </Card>
  );
}

function Study({ c, studyMinutes, setStudyMinutes }) {
  return (
    <Card c={c} icon={BookOpen} title="Focus sessions" desc="How long Study With Me sessions last by default. You can still change it before each session.">
      <Choice c={c} value={studyMinutes} onChange={setStudyMinutes} options={[15, 30, 45, 60].map((m) => ({ value: m, label: `${m} min` }))} />
    </Card>
  );
}

function ExamPrep({ c, exam, studyExamDate, setStudyExamDate }) {
  const days = studyExamDate ? Math.ceil((new Date(studyExamDate) - new Date(new Date().toDateString())) / 86400000) : null;
  return (
    <Card c={c} icon={Target} title={`${exam} exam date`} desc="Drives the countdown and your AI Study Plan.">
      <input type="date" value={studyExamDate || ""} onChange={(e) => setStudyExamDate(e.target.value)} style={{ padding: "11px 14px", borderRadius: 10, border: `1px solid ${c.border}`, background: c.inset, color: c.text, fontSize: 14, fontFamily: "inherit", colorScheme: c.bg === "#11131A" ? "dark" : "light" }} />
      {days != null && <div style={{ fontSize: 14, fontWeight: 700, marginTop: 12 }}>{days > 0 ? `${days} days to go` : days === 0 ? "It's exam day. All the best!" : "This date has passed. Set your next exam."}</div>}
    </Card>
  );
}

function Voice({ c, voiceLang, setVoiceLang, wakeWordEnabled, setWakeWordEnabled, isPaidPlan, onOpenPlans }) {
  return (
    <>
      <Card c={c} icon={AudioLines} title="Voice input language" desc="The language you speak in when using the mic.">
        <Choice c={c} value={voiceLang} onChange={setVoiceLang} options={[{ value: "en-IN", label: "English" }, { value: "kn-IN", label: "ಕನ್ನಡ Kannada" }]} />
      </Card>
      <Card c={c}>
        <Row c={c} label={'"Hey Darling" wake word'} hint="Keeps the mic listening while this tab is open, and opens a voice call when you say it.">
          <Toggle c={c} on={wakeWordEnabled} onChange={setWakeWordEnabled} label="Wake word" />
        </Row>
        <Row c={c} label="Natural read-aloud voice and live calls" hint={isPaidPlan ? "Included in your plan" : "Included in every paid plan. Free uses your browser's voice."} onClick={isPaidPlan ? undefined : onOpenPlans}>
          {isPaidPlan ? <Check size={17} color={c.ok} /> : <Crown size={15} color={c.muted} />}
        </Row>
      </Card>
    </>
  );
}

function Billing({ c, currentPlan, isPaidPlan, subscription, onOpenPlans, onCancelSubscription, cancelBusy, usageLine, isGuest, collegePlan, onCollegePlan, collegeCode, seasonPass, trial }) {
  const fromCollege = collegePlan && collegePlan.planId === currentPlan.id && !subscription;
  const fromSeason = seasonPass && seasonPass.planId === currentPlan.id && !subscription && !fromCollege;
  const fromTrial = trial && trial.planId === currentPlan.id && !subscription && !fromCollege && !fromSeason;
  const note = fromCollege
    ? `From ${collegePlan.collegeName || "your college"} · until ${fmtDate(collegePlan.expiresAt - 1000)}`
    : fromSeason
    ? `Exam Season Pass · until ${fmtDate(seasonPass.expiresAt)} · no auto-renewal`
    : fromTrial
    ? `Free trial · ends ${fmtDate(trial.expiresAt)} · nothing to cancel`
    : isPaidPlan
    ? subscription?.expiresAt ? `${subscription.subscriptionId ? "Renews" : "Active until"} ${fmtDate(subscription.expiresAt)}` : "Active"
    : IS_ANDROID_APP ? "Free doubts reset every midnight." : "Explore premium learning features.";
  return (
    <>
    <Card c={c} icon={CreditCard} title={IS_ANDROID_APP ? "Your plan" : "Subscription & Billing"} desc={IS_ANDROID_APP ? "Your plan belongs to your iBuddie account, so it's the same on every device." : "Manage your subscription & billing settings and preferences here."}>
      <PlanBox c={c} plan={currentPlan} note={note} />
      <div style={{ fontSize: 12.5, color: c.muted, marginBottom: 14 }}>
        {usageLine}
      </div>
      {currentPlan.id !== "elite" && !IS_ANDROID_APP && <div style={{ display: "grid" }}><Btn c={c} onClick={onOpenPlans}>{isPaidPlan ? "See higher plans" : "Explore subscription plans"}</Btn></div>}
      {subscription?.subscriptionId && (
        <div style={{ marginTop: 10, display: "grid" }}>
          <Btn c={c} variant="secondary" onClick={onCancelSubscription} disabled={cancelBusy}>{cancelBusy ? "Cancelling…" : "Cancel auto-renewal"}</Btn>
        </div>
      )}
      {isGuest && !IS_ANDROID_APP && <div style={{ fontSize: 12, color: c.muted, marginTop: 10 }}>Sign in first to subscribe. A plan needs an account to belong to.</div>}
    </Card>
    {!isGuest && (collegePlan || !IS_ANDROID_APP) && <CollegeCode c={c} collegePlan={collegePlan} onCollegePlan={onCollegePlan} initialCode={collegeCode} />}
    </>
  );
}

// A college that bought iBuddie seats for its students gives them a college code. Entering it
// here gives the college's plan until its end date (checked and stored on the server, see
// lib/collegeLicense.js). On the Android app the box is hidden (no buying or unlocking in the
// app) but a college plan joined on the website still shows.
function CollegeCode({ c, collegePlan, onCollegePlan, initialCode }) {
  const [code, setCode] = useState(initialCode || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function redeem() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await callCollege("redeemLicense", { code });
      onCollegePlan?.(r.subscription);
      setMsg({ ok: true, text: r.already ? "You're already on this college plan." : `Done! You're on ${r.subscription.collegeName}'s plan now.` });
      setCode("");
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }
  async function leave() {
    if (!window.confirm(`Leave ${collegePlan.collegeName}'s plan? Your seat goes back to the college and you'll need the code again to rejoin.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await callCollege("leaveLicense");
      onCollegePlan?.(r.subscription);
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card c={c} icon={School} title="College code" desc={collegePlan ? null : "If your college bought iBuddie for its students, enter the code your college gave you."}>
      {collegePlan ? (
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>{collegePlan.collegeName || "Your college"}</div>
          <div style={{ fontSize: 13, color: c.muted, marginBottom: 12 }}>Your college gives you the {collegePlan.planId.charAt(0).toUpperCase() + collegePlan.planId.slice(1)} plan until {fmtDate(collegePlan.expiresAt - 1000)}.</div>
          {!IS_ANDROID_APP && <Btn c={c} variant="secondary" onClick={leave} disabled={busy}>{busy ? "Leaving…" : "Leave college plan"}</Btn>}
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-2345" autoCapitalize="characters" maxLength={12} disabled={busy}
            onKeyDown={(e) => { if (e.key === "Enter" && code.trim()) redeem(); }}
            style={{ flex: "1 1 160px", padding: "11px 14px", borderRadius: 10, border: `1px solid ${c.border}`, background: c.inset, color: c.text, fontSize: 15, fontFamily: "ui-monospace, monospace", letterSpacing: "0.12em" }} />
          <Btn c={c} onClick={redeem} disabled={busy || !code.trim()}>{busy ? "Checking…" : "Join"}</Btn>
        </div>
      )}
      {msg && <div style={{ fontSize: 12.5, color: msg.ok ? c.ok : c.danger, marginTop: 10 }}>{msg.text}</div>}
    </Card>
  );
}

function Privacy({ c, onClearHistory, onLogout, isGuest }) {
  const [cleared, setCleared] = useState(false);
  return (
    <Card c={c} icon={ShieldCheck} title="Privacy & Security" desc={isGuest ? "Guest chats stay on this device only." : "Your chats, streaks and plan are saved to your iBuddie account so they follow you across devices."}>
      <Row c={c} label="Clear all chat history" hint={cleared ? "Done. Your chat history was cleared." : "Deletes every saved conversation. This can't be undone."}>
        <Btn c={c} variant="danger" disabled={cleared} onClick={async () => {
          if (!window.confirm("Delete all your chat history? This can't be undone.")) return;
          await onClearHistory();
          setCleared(true);
        }}><Trash2 size={14} /> Clear</Btn>
      </Row>
      <Row c={c} label="Sign out" hint="Signs you out on this device">
        <Btn c={c} variant="secondary" onClick={onLogout}><LogOut size={14} /> Sign out</Btn>
      </Row>
      <DeleteAccount c={c} onLogout={onLogout} isGuest={isGuest} />
    </Card>
  );
}

// Deletes the account and everything saved with it (api/_routes/account.js), then signs out.
// Google Play requires this inside the app; the same is explained at /delete-account.
function DeleteAccount({ c, onLogout, isGuest }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "delete", confirm: typed.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      alert("Your iBuddie account and everything saved with it have been deleted.");
      onLogout();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <Row c={c} label="Delete my account" hint={isGuest ? "Deletes this guest session and everything saved with it" : "Deletes your account, chats, test results and progress for good"}>
        <Btn c={c} variant="danger" disabled={open} onClick={() => setOpen(true)}><Trash2 size={14} /> Delete</Btn>
      </Row>
      {open && (
        <div style={{ border: `1px solid ${c.danger}`, borderRadius: 14, padding: 14, marginTop: 6 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: c.danger, marginBottom: 6 }}>This can't be undone</div>
          <div style={{ fontSize: 12.5, color: c.muted, lineHeight: "18px", marginBottom: 10 }}>
            Your sign-in, chat history, mock-test results, study plan, streaks and college membership are deleted. Any paid plan stops renewing and ends straight away. Type DELETE to confirm.
          </div>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" autoCapitalize="characters" disabled={busy}
            style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: `1px solid ${c.border}`, background: "transparent", color: c.text, fontSize: 14, fontFamily: "inherit", marginBottom: 10 }} />
          {error && <div style={{ fontSize: 12.5, color: c.danger, marginBottom: 10 }}>{error}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Btn c={c} variant="danger" disabled={busy || typed.trim() !== "DELETE"} onClick={remove}>{busy ? "Deleting…" : "Delete my account"}</Btn>
            <Btn c={c} variant="secondary" disabled={busy} onClick={() => { setOpen(false); setTyped(""); setError(""); }}>Cancel</Btn>
          </div>
        </div>
      )}
    </>
  );
}

function Help({ c, onReport, supportUnread }) {
  return (
    <Card c={c} icon={CircleHelp} title="Help & Support" desc="Something wrong with an answer, a video or a payment? Tell us and we'll reply here in the app.">
      <Row c={c} label="Report a problem" hint="Goes straight to the iBuddie team" onClick={() => onReport("new")}><MessageSquareWarning size={16} color={c.muted} /></Row>
      <Row c={c} label="My reports" hint={supportUnread ? "You have a new reply" : "Check replies to what you reported"} onClick={() => onReport("mine")}>
        {supportUnread && <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.accent }} />}
        <ChevronRight size={16} color={c.muted} />
      </Row>
    </Card>
  );
}

// WhatsApp updates: the student's own number (welcome + announcements) and a parent's number
// for the Sunday report. Saved server-side (api/_routes/whatsapp.js), only with consent ticked.
async function callEmail(body) {
  const res = await fetch("/api/email", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Couldn't reach iBuddie. Please try again.");
  return data;
}

// Email preferences. Welcome, plan receipts and "plan ends soon" emails always go (they're
// about the account); announcements and the Sunday summary can be turned off here.
function EmailUpdates({ c }) {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    callEmail({ action: "get" }).then(setF).catch(() => setF(null));
  }, []);
  if (!f || !f.email) return null;
  async function toggle(key, value) {
    const next = { ...f, [key]: value };
    setF(next);
    setBusy(true);
    setMsg(null);
    try {
      setF(await callEmail({ action: "save", announcements: next.announcements, weekly: next.weekly }));
      setMsg({ ok: true, text: "Saved." });
    } catch (e) {
      setF(f);
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }
  const row = (key, label, hint) => (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 4px", borderTop: `1px solid ${c.border}`, cursor: "pointer" }}>
      <input type="checkbox" checked={f[key]} disabled={busy} onChange={(e) => toggle(key, e.target.checked)} style={{ marginTop: 3 }} />
      <span>
        <span style={{ display: "block", fontSize: 14, fontWeight: 600 }}>{label}</span>
        <span style={{ display: "block", fontSize: 12.5, color: c.muted }}>{hint}</span>
      </span>
    </label>
  );
  return (
    <Card c={c} icon={Mail} title="Email updates" desc={`Sent to ${f.email}.`}>
      {row("announcements", "News and announcements", "Exam dates, new lessons and features from the iBuddie team.")}
      {row("weekly", "Weekly study summary", "Every Sunday: your doubts, mock tests, average score and streak.")}
      <div style={{ fontSize: 12, color: c.muted, padding: "8px 4px 0", borderTop: `1px solid ${c.border}` }}>
        Emails about your account (welcome, plan receipts, plan ending soon) always come.
        {msg && <span style={{ marginLeft: 8, color: msg.ok ? c.accent : "#C2410C" }}>{msg.text}</span>}
      </div>
    </Card>
  );
}

async function callWhatsApp(body) {
  const res = await fetch("/api/whatsapp", { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Couldn't reach iBuddie. Please try again.");
  return data;
}

// Download iBuddie's WhatsApp number as a contact (with the logo), so chats show "iBuddie".
async function saveIBuddieContact() {
  let photo = "";
  try {
    const buf = await (await fetch("/brand/pwa-maskable-192.png")).arrayBuffer();
    let bin = "";
    for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
    photo = btoa(bin);
  } catch {
    // No logo is fine; the name and number are what matter.
  }
  const url = URL.createObjectURL(new Blob([contactVCard(photo)], { type: "text/vcard" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "iBuddie.vcf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function WhatsAppUpdates({ c }) {
  const [f, setF] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    callWhatsApp({ action: "get" })
      .then((d) => { setF(d); setSaved(d); })
      .catch(() => setF({ studentPhone: "", studentOptIn: false, parentPhone: "", parentOptIn: false }));
  }, []);
  if (!f) return null;
  const changed = JSON.stringify(f) !== JSON.stringify(saved);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setMsg(null); };
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const d = await callWhatsApp({ action: "save", ...f });
      setF(d);
      setSaved(d);
      setMsg({ ok: true, text: "Saved." });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }
  const field = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: `1px solid ${c.border}`, background: c.bg || "transparent", color: "inherit", fontSize: 14, fontFamily: "inherit", marginTop: 6 };
  return (
    <Card c={c} icon={MessageCircle} title="WhatsApp updates" desc="Get iBuddie news on WhatsApp, and send your parent a short report every Sunday.">
      <div style={{ padding: "10px 4px", borderTop: `1px solid ${c.border}` }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Your WhatsApp number</div>
        <input value={f.studentPhone} onChange={(e) => set("studentPhone", e.target.value)} placeholder="10-digit mobile number" inputMode="tel" style={field} />
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginTop: 8, color: c.muted }}>
          <input type="checkbox" checked={f.studentOptIn} onChange={(e) => set("studentOptIn", e.target.checked)} style={{ marginTop: 2 }} />
          Send me iBuddie updates on WhatsApp. I can turn this off any time.
        </label>
      </div>
      <div style={{ padding: "10px 4px", borderTop: `1px solid ${c.border}` }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Parent's WhatsApp number</div>
        <input value={f.parentPhone} onChange={(e) => set("parentPhone", e.target.value)} placeholder="10-digit mobile number" inputMode="tel" style={field} />
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginTop: 8, color: c.muted }}>
          <input type="checkbox" checked={f.parentOptIn} onChange={(e) => set("parentOptIn", e.target.checked)} style={{ marginTop: 2 }} />
          My parent agrees to get a weekly WhatsApp report of my doubts, tests, scores and streak.
        </label>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
        <Btn c={c} onClick={save} disabled={busy || !changed}>{busy ? "Saving…" : "Save"}</Btn>
        {msg && <span style={{ fontSize: 12.5, color: msg.ok ? c.accent : "#C2410C" }}>{msg.text}</span>}
      </div>
      <div style={{ padding: "12px 4px 2px", borderTop: `1px solid ${c.border}`, marginTop: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Save iBuddie on your phone</div>
        <div style={{ fontSize: 12.5, color: c.muted, margin: "4px 0 10px", lineHeight: 1.45 }}>
          Our messages come from {SENDER.display}. Save it as a contact so they show as iBuddie with our logo, and say hi once so our updates reach you.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn c={c} variant="secondary" onClick={saveIBuddieContact}>Save iBuddie contact</Btn>
          <Btn c={c} variant="secondary" onClick={() => window.open(SAY_HI_URL, "_blank", "noopener")}>Say hi on WhatsApp</Btn>
        </div>
      </div>
    </Card>
  );
}

const BODIES = {
  overview: Overview, profile: Profile, academic: Academic, appearance: Appearance, notifications: Notifications,
  ai: AiAssistant, study: Study, exam: ExamPrep, voice: Voice, billing: Billing, privacy: Privacy, help: Help,
};
