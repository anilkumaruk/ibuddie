// Is this page running inside the iBuddie Android app (a Trusted Web Activity)?
//
// Google Play doesn't allow an app to sell digital subscriptions through any payment system
// other than Play's billing, or to point students to one. So inside the Android app there is
// no buying at all: no prices, no plans sheet, no Razorpay. A student who subscribes on the
// website gets the same plan in the app, because plans belong to the account.
//
// The app opens https://ai.ibuddie.in/?source=android, and Chrome reports the app as the
// referrer (android-app://<package>). Either one marks the session. It's kept in
// sessionStorage, not localStorage: a TWA shares Chrome's storage for the site, so
// localStorage would also hide buying when the same student later opens the site in Chrome.
// sessionStorage lives as long as the app's tab, across reloads and in-app navigation.

const KEY = "ibuddie.androidApp";

function detect() {
  if (typeof window === "undefined") return false;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("source") === "android";
    const fromReferrer = (document.referrer || "").startsWith("android-app://");
    if (fromUrl || fromReferrer) {
      window.sessionStorage.setItem(KEY, "1");
      return true;
    }
    return window.sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export const IS_ANDROID_APP = detect();
