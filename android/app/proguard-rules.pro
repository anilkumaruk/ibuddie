# android-browser-helper enables/disables its own components by class name at runtime
# (e.g. on launch), so they must keep their names.
-keep class com.google.androidbrowserhelper.** { *; }
-keep class androidx.browser.** { *; }
-keep class in.ibuddie.app.** { *; }
