import { useState, useEffect, useCallback } from "react";
import { onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import {
  Home, Film, Users as UsersIcon, LogOut, Loader2, Menu, X, ExternalLink, ShieldCheck, School, Inbox, Megaphone, MessageCircle, Mail,
  BookOpen, BarChart3, IndianRupee, Cpu, Crown, Library, Ticket, Trophy, Shapes, UserCheck, Filter,
  Image as ImageIcon,
} from "lucide-react";
import { auth } from "../Login.jsx";
import { TEXT, MUTED, BORDER, INK, INK_SOFT, card, SPIN_CSS, STAFF_THEME_CSS } from "../college/theme.js";
import { Button, ErrorNote, BrandLogo } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import Overview from "./Overview.jsx";
import VideoLibrary from "./VideoLibrary.jsx";
import Users from "./Users.jsx";
import FollowUp from "./FollowUp.jsx";
import Funnel from "./Funnel.jsx";
import Colleges from "./Colleges.jsx";
import Feedback from "./Feedback.jsx";
import Notices from "./Notices.jsx";
import Posters from "./Posters.jsx";
import WhatsApp from "./WhatsApp.jsx";
import Email from "./Email.jsx";
import Content from "./Content.jsx";
import VideoStats from "./VideoStats.jsx";
import Payments from "./Payments.jsx";
import AiCosts from "./AiCosts.jsx";
import Plans from "./Plans.jsx";
import CollegePlans from "./CollegePlans.jsx";
import ContentBank from "./ContentBank.jsx";
import Battles from "./Battles.jsx";
import Diagrams from "./Diagrams.jsx";

// iBuddie admin panel (/admin/, served at admin.ibuddie.in). Google sign-in, then /api/admin
// confirms the account is on ADMIN_EMAILS — this page only decides what to show; every action
// is checked again on the server.

const BASE_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
  ${STAFF_THEME_CSS}
  html, body { margin: 0; background: var(--ib-page); color: ${TEXT}; font-family: 'Inter', system-ui, sans-serif; color-scheme: light; }
  * { box-sizing: border-box; }
  button, input, select, textarea { font-family: inherit; }
  input:focus, select:focus, textarea:focus { outline: 2px solid var(--ib-ink-soft); border-color: var(--ib-ink-line); }
  code { background: var(--ib-paper); border-radius: 5px; padding: 1px 5px; font-size: 0.92em; }
  ${SPIN_CSS}
`;

const PAGES = [
  { key: "overview", label: "Overview", icon: Home, component: Overview },
  { key: "users", label: "Users", icon: UsersIcon, component: Users },
  { key: "follow-up", label: "Follow up", icon: UserCheck, component: FollowUp },
  { key: "funnel", label: "Signup funnel", icon: Filter, component: Funnel },
  { key: "colleges", label: "Colleges", icon: School, component: Colleges, badge: "pendingColleges" },
  { key: "college-plans", label: "College plans", icon: Ticket, component: CollegePlans },
  { key: "feedback", label: "Feedback", icon: Inbox, component: Feedback, badge: "openFeedback" },
  { key: "notices", label: "Notices", icon: Megaphone, component: Notices },
  { key: "poster", label: "Home poster", icon: ImageIcon, component: Posters },
  { key: "whatsapp", label: "WhatsApp", icon: MessageCircle, component: WhatsApp },
  { key: "email", label: "Email", icon: Mail, component: Email },
  { key: "content", label: "Content", icon: BookOpen, component: Content },
  { key: "bank", label: "Content bank", icon: Library, component: ContentBank },
  { key: "diagrams", label: "Diagram library", icon: Shapes, component: Diagrams },
  { key: "videos", label: "Video lessons", icon: Film, component: VideoLibrary },
  { key: "video-stats", label: "Video stats", icon: BarChart3, component: VideoStats },
  { key: "battles", label: "Battle leaderboard", icon: Trophy, component: Battles },
  { key: "plans", label: "Plans", icon: Crown, component: Plans },
  { key: "payments", label: "Payments", icon: IndianRupee, component: Payments },
  { key: "ai", label: "AI costs", icon: Cpu, component: AiCosts, badge: "aiAlerts" },
];
const BADGE_REFRESH_MS = 5 * 60_000;
const SIDEBAR_WIDTH = 236;

const pageFromHash = () => {
  const key = window.location.hash.replace(/^#\/?/, "");
  return PAGES.some((p) => p.key === key) ? key : "overview";
};

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 860);
  useEffect(() => {
    const onResize = () => setMobile(window.innerWidth < 860);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return mobile;
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 01-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.88 2.7-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.84.86-3.06.86-2.35 0-4.34-1.59-5.05-3.72H.98v2.33A9 9 0 009 18z"/><path fill="#FBBC05" d="M3.95 10.7A5.4 5.4 0 013.68 9c0-.59.1-1.17.27-1.7V4.97H.98A9 9 0 000 9c0 1.45.35 2.83.98 4.03l2.97-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 00.98 4.97l2.97 2.33C4.66 5.17 6.65 3.58 9 3.58z"/></svg>
  );
}

function SignIn({ error: outerError, signedInAs }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function google() {
    setBusy(true);
    setError("");
    try {
      if (auth.currentUser) await signOut(auth);
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      if (e?.code !== "auth/popup-closed-by-user") setError(e?.message || "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "min(400px, 100%)" }}>
        <div style={{ textAlign: "center", marginBottom: 18 }}>
          <BrandLogo size={26} badge="ADMIN" />
          <div style={{ fontSize: 13.5, color: MUTED, marginTop: 10 }}>For the iBuddie team only.</div>
        </div>
        <div style={{ ...card, padding: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 17, fontWeight: 800, color: TEXT, marginBottom: 14 }}><ShieldCheck size={18} color={INK} /> Admin sign-in</div>
          <ErrorNote>{outerError || error}</ErrorNote>
          {signedInAs && <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>Signed in as {signedInAs}. Use an admin Google account instead.</div>}
          <Button variant="secondary" disabled={busy} onClick={google} style={{ width: "100%", padding: "11px 0" }}>
            {busy ? <Loader2 size={14} className="spin" /> : <GoogleIcon />} Continue with Google
          </Button>
        </div>
      </div>
    </div>
  );
}

function badgeValue(badges, key) {
  const v = badges?.[key];
  return Array.isArray(v) ? (v.length ? "!" : 0) : v || 0;
}

function Sidebar({ page, onNavigate, admin, onSignOut, isMobile, onClose, badges }) {
  return (
    <div style={{ width: SIDEBAR_WIDTH, height: "100%", background: "#FBFBFE", borderRight: `1px solid ${BORDER}`, display: "flex", flexDirection: "column", padding: "20px 14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 8px", marginBottom: 26 }}>
        <BrandLogo size={24} badge="ADMIN" />
        {isMobile && <X size={20} color={MUTED} style={{ cursor: "pointer" }} onClick={onClose} />}
      </div>
      <nav style={{ display: "flex", flexDirection: "column", gap: 2, overflowY: "auto" }}>
        {PAGES.map((item) => {
          const active = page === item.key;
          const badge = item.badge ? badgeValue(badges, item.badge) : 0;
          return (
            <button
              key={item.key}
              onClick={() => onNavigate(item.key)}
              style={{
                display: "flex", alignItems: "center", gap: 12, padding: "9px 14px", borderRadius: 11, border: "none", cursor: "pointer",
                fontSize: 14, fontWeight: active ? 600 : 500, textAlign: "left",
                background: active ? "linear-gradient(135deg, #5B3FE0, #4A32C2)" : "transparent",
                color: active ? "#FFFFFF" : TEXT, boxShadow: active ? "0 6px 14px rgba(91,63,224,0.25)" : "none",
              }}
            >
              <item.icon size={18} /> <span style={{ flex: 1 }}>{item.label}</span>
              {badge ? (
                <span style={{ minWidth: 20, height: 20, borderRadius: 999, padding: "0 6px", fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", background: active ? "#FFFFFF" : item.badge === "aiAlerts" ? "#B23B3B" : "#5B3FE0", color: active ? "#4A32C2" : "#FFFFFF" }}>{badge}</span>
              ) : null}
            </button>
          );
        })}
      </nav>
      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
        <a href="https://ai.ibuddie.in" target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: MUTED, textDecoration: "none", padding: "0 8px" }}>
          <ExternalLink size={13} /> Open ai.ibuddie.in
        </a>
        <div style={{ background: INK_SOFT, borderRadius: 12, padding: "10px 12px" }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{admin.name || "Admin"}</div>
          <div style={{ fontSize: 11.5, color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{admin.email}</div>
          <button onClick={onSignOut} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, border: "none", background: "none", padding: 0, fontSize: 12.5, color: INK, fontWeight: 600, cursor: "pointer" }}>
            <LogOut size={13} /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminApp() {
  const [user, setUser] = useState(undefined); // undefined = loading auth state
  const [admin, setAdmin] = useState(null);
  const [denied, setDenied] = useState("");
  const [page, setPage] = useState(pageFromHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [badges, setBadges] = useState(null);
  const isMobile = useIsMobile();

  const refreshBadges = useCallback(() => {
    callAdmin("badges").then(setBadges).catch(() => {});
  }, []);
  useEffect(() => {
    if (!admin) return undefined;
    refreshBadges();
    const t = setInterval(refreshBadges, BADGE_REFRESH_MS);
    return () => clearInterval(t);
  }, [admin, refreshBadges]);

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = BASE_CSS;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setAdmin(null);
    setDenied("");
    setUser(u);
    if (!u || u.isAnonymous) return;
    try {
      setAdmin(await callAdmin("me"));
    } catch (e) {
      setDenied(e.message);
    }
  }), []);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((key) => {
    window.location.hash = `/${key}`;
    setPage(key);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, []);

  if (user === undefined || (user && !user.isAnonymous && !admin && !denied)) {
    return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}><Loader2 size={22} color={MUTED} className="spin" /></div>;
  }
  if (!admin) return <SignIn error={denied} signedInAs={user && !user.isAnonymous ? user.email : ""} />;

  const sidebar = <Sidebar page={page} onNavigate={navigate} admin={admin} onSignOut={() => signOut(auth)} isMobile={isMobile} onClose={() => setMenuOpen(false)} badges={badges} />;
  const Page = PAGES.find((p) => p.key === page).component;

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      {!isMobile && <div style={{ position: "sticky", top: 0, height: "100vh", flexShrink: 0 }}>{sidebar}</div>}
      {isMobile && menuOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex" }}>
          <div style={{ height: "100%" }}>{sidebar}</div>
          <div style={{ flex: 1, background: "rgba(20,18,40,0.35)" }} onClick={() => setMenuOpen(false)} />
        </div>
      )}
      <main style={{ flex: 1, minWidth: 0 }}>
        {isMobile && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: `1px solid ${BORDER}`, background: "#FFFFFF", position: "sticky", top: 0, zIndex: 10 }}>
            <Menu size={22} color={TEXT} style={{ cursor: "pointer" }} onClick={() => setMenuOpen(true)} />
            <BrandLogo size={20} badge="ADMIN" />
          </div>
        )}
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: isMobile ? 16 : "28px 32px" }}>
          <Page isMobile={isMobile} onNavigate={navigate} onBadgeChange={refreshBadges} badges={badges} />
        </div>
      </main>
    </div>
  );
}
