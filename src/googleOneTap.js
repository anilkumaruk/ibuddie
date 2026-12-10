// Google's own "Sign in with Google" sheet (One Tap / FedCM). It slides up inside the
// page, so students never leave the app for a firebaseapp.com tab. The ID token it
// returns is handed to Firebase, giving the same Firebase account as the popup flow.
// If VITE_GOOGLE_CLIENT_ID is not set, or the sheet can't show, nothing happens and
// the "Continue with Google" button (popup) still works as before.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const GIS_SRC = "https://accounts.google.com/gsi/client";

let loading = null;
let initialized = false;
let handler = null;

function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = GIS_SRC;
      s.async = true;
      s.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error("GIS missing")));
      s.onerror = () => { loading = null; reject(new Error("GIS failed to load")); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// Shows the sheet and calls onIdToken(idToken) when the student picks an account.
// Returns a cleanup function that hides it again.
export function startOneTap(onIdToken) {
  if (!CLIENT_ID || typeof window === "undefined") return () => {};
  let active = true;
  handler = onIdToken;
  loadGis()
    .then((google) => {
      if (!active) return;
      if (!initialized) {
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (res) => { if (res?.credential) handler?.(res.credential); },
          auto_select: false,
          cancel_on_tap_outside: true,
          context: "signin",
          itp_support: true,
          use_fedcm_for_prompt: true,
        });
        initialized = true;
      }
      google.accounts.id.prompt();
    })
    .catch((e) => console.warn("One Tap unavailable:", e.message));
  return () => {
    active = false;
    handler = null;
    try { window.google?.accounts?.id?.cancel(); } catch { /* ignore */ }
  };
}
