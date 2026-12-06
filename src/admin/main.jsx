import { createRoot } from "react-dom/client";
import AdminApp from "./AdminApp.jsx";

// Entry for the iBuddie admin panel (/admin/, served at admin.ibuddie.in) — a separate page
// from the student app and the staff portal. Every action is checked server-side by /api/admin.
createRoot(document.getElementById("root")).render(<AdminApp />);
