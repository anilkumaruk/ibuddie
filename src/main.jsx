import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { signOut, onAuthStateChanged } from "firebase/auth";
import { terminate, clearIndexedDbPersistence } from "firebase/firestore";
import App from "./App.jsx";
import Login, { auth, db, startGuestSession } from "./Login.jsx";
import { Wordmark, BrandIcon } from "./brand.jsx";
import { T } from "./theme.js";
import "./index.css";
import "./motion.css";
import "./firebase";
import { registerServiceWorker } from "./registerSW.js";
import { initDepth } from "./ui/depth.jsx";
import { cleanName } from "../lib/userName.js";

registerServiceWorker();
initDepth(); // 3D card tilt + Back-aware page turns (src/ui/depth.jsx)

// Someone who hasn't signed in sees the real home page first, and the login opens as a popup
// over it a moment later. They can close it and look around, but every tap or text box in
// the app needs an account, so it brings the login straight back. The visitor counts as a
// guest inside App (uid null), which switches off every read and write of a profile.
const VISITOR = { uid: null, isGuest: true, isVisitor: true, name: "" };
const LOGIN_POPUP_DELAY_MS = 900;

function VisitorHome({ loginMode, onLogin }) {
  const [loginOpen, setLoginOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  // "Try 2 free doubts first", or closing the popup: carry on as a guest. The guest gets the
  // free doubts and a lesson preview; after that the app asks them to sign in.
  async function tryFree() {
    if (starting) return;
    setStarting(true);
    try {
      onLogin(await startGuestSession());
    } catch (e) {
      console.error("Guest session failed:", e);
      setLoginOpen(false); // still let them look around; any tap brings the login back
    } finally {
      setStarting(false);
    }
  }
  // An explicit mode (a guest who chose "Continue with Email") opens the form at once.
  useEffect(() => {
    if (loginMode !== "choice") { setLoginOpen(true); return; }
    const t = setTimeout(() => setLoginOpen(true), LOGIN_POPUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [loginMode]);

  function askToSignIn(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "focus") e.target.blur?.();
    setLoginOpen(true);
  }

  return (
    <>
      <div
        aria-hidden={loginOpen ? "true" : undefined}
        onClickCapture={askToSignIn}
        onFocusCapture={(e) => { if (e.target.matches?.("input, textarea, select, [contenteditable='true']")) askToSignIn(e); }}
      >
        <App user={VISITOR} onLogout={() => setLoginOpen(true)} onExitGuest={() => setLoginOpen(true)} onNameChange={() => {}} />
      </div>
      {loginOpen && <Login asSheet onClose={tryFree} onTryFree={tryFree} onLogin={onLogin} initialMode={loginMode} />}
    </>
  );
}

function Root() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  // Which screen the login page opens on. Normally "choice"; set to "email" when a guest
  // taps "Continue with Email" on the limit prompt, so they land on the form directly.
  const [loginMode, setLoginMode] = useState("choice");

  useEffect(() => {
    // Firebase normally resolves the session almost instantly from local
    // persistence, but on a flaky connection (or a stalled auth request) it
    // can hang indefinitely. Never leave the user staring at a blank screen —
    // fall back to the login screen if it takes too long.
    const failSafe = setTimeout(() => setCheckingSession(false), 8000);

    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        clearTimeout(failSafe);
        if (firebaseUser) {
          setUser({
            uid: firebaseUser.uid,
            // isAnonymous is Firebase's own flag for a signInAnonymously() session — the
            // single source of truth for "this is a guest", so a page reload keeps the
            // guest a guest instead of quietly promoting them.
            isGuest: firebaseUser.isAnonymous,
            name: firebaseUser.isAnonymous
              ? "Guest"
              : cleanName(firebaseUser.displayName), // never an email or phone number
          });
        } else {
          setUser(null);
        }
        setCheckingSession(false);
      },
      (error) => {
        clearTimeout(failSafe);
        console.error("Auth state error:", error);
        setCheckingSession(false);
      }
    );

    return () => {
      clearTimeout(failSafe);
      unsubscribe();
    };
  }, []);

  async function handleLogout() {
    setLoginMode("choice");
    try {
      await signOut(auth);
    } catch (e) {
      console.error("Logout error:", e);
    }
    setUser(null);
    // Remove this student's offline copy of their data (Login.jsx keeps one), so the next
    // person to use this phone can't see it. The database can't be used after that, so the
    // page reloads onto a fresh login screen.
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (e) {
      console.warn("Couldn't clear offline data:", e);
    }
    window.location.reload();
  }

  // A guest who ran out of free questions chose "Continue with Email" on the limit prompt.
  // End the anonymous session and open the existing login page on its email form — the
  // email/password flow itself is untouched. (The prompt's Google button doesn't come
  // through here: it runs the same native Google popup in place, without leaving the app.)
  // A guest who wants to sign in (the Sign in button, or "Continue with Email" on the limit
  // prompt). The login opens as a popup over the app; signing in replaces the guest session.
  const [guestLogin, setGuestLogin] = useState(null); // null | "choice" | "email"
  function handleExitGuest(mode) {
    setGuestLogin(mode === "choice" ? "choice" : "email");
  }

  // First-load screen in the T8 brand (iBuddie-Logo-Kit-T8): maroon, icon, wordmark, tagline.
  if (checkingSession) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
          background: `linear-gradient(135deg, ${T.brand.maroonDeep}, ${T.brand.maroonBright})`,
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <BrandIcon size={96} style={{ boxShadow: "0 12px 32px rgba(0,0,0,0.25)", animation: "brandPulse 2.4s ease-in-out infinite" }} />
        <Wordmark height={40} onDark />
        <div style={{ color: T.brand.cream, fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", textAlign: "center", padding: "0 16px" }}>
          ಕಲಿ · ಬೆಳೆ · ಗೆಲ್ಲು · LEARN · GROW · WIN
        </div>
        <style>{"@keyframes brandPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.04); } }"}</style>
      </div>
    );
  }

  const signIn = (u) => { setGuestLogin(null); setUser({ ...u, name: cleanName(u?.name) }); };
  return user
    ? (
      <>
        <App user={user} onLogout={handleLogout} onExitGuest={handleExitGuest} onNameChange={(name) => setUser((u) => (u ? { ...u, name } : u))} />
        {user.isGuest && guestLogin && <Login asSheet onClose={() => setGuestLogin(null)} onLogin={signIn} initialMode={guestLogin} />}
      </>
    )
    : <VisitorHome loginMode={loginMode} onLogin={signIn} />;
}

// App.jsx owns the actual module -> URL mapping (see VIEW_TO_PATH/SEGMENT_TO_VIEW there) and
// derives its `view` state from useLocation() directly, rather than matching against a
// <Routes> tree — the whole app (sidebar, header, every module) already lives in one
// component keyed off a single `view` string, so BrowserRouter only needs to supply router
// context (history, location) for that existing switch to read from.
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Root />
  </BrowserRouter>
);