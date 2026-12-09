// Design tokens for the student app (ibuddie-redesign/REDESIGN_SPEC.md §1). Every colour,
// radius and font in the app's inline styles should come from here.
// Alpha variants are written as `${T.gold}14` (8-digit hex), as elsewhere in the app.

export const T = {
  paper: "#F2EFE7", card: "#FBFAF6", sunk: "#E9E5DA", rule: "#DED8C9", rule2: "#CFC8B6",
  ink: "#17140F", ink2: "#4E483D", ink3: "#857D6E",
  gold: "#B8860B", goldDark: "#8E6708", goldSoft: "#F4E7C3",
  green: "#2F6B4A", greenSoft: "#DCEBE1",
  red: "#B04A33", redSoft: "#F5DDD5",
  blue: "#2C5C8F", blueSoft: "#DCE7F2", // Physics
  plum: "#6E4A8E", plumSoft: "#E8DFF0", // Maths
  radius: { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 },
  space: [4, 8, 12, 16, 24, 32, 48],
  font: {
    display: "'Inter Display', Inter, system-ui, sans-serif",
    body: "Inter, system-ui, sans-serif",
    mono: "'IBM Plex Mono', ui-monospace, monospace",
  },
  shadow: { composer: "0 6px 24px rgba(23,20,15,.08)", device: "0 1px 2px rgba(0,0,0,.08)" },
  // iBuddie T8 brand (iBuddie-Logo-Kit-T8). Maroon only for brand moments: the logo, the
  // first-load screen, plan cards, the Pro badge and primary upgrade buttons.
  brand: { maroon: "#7A1230", maroonDeep: "#4A0A1E", maroonBright: "#8E1537", cream: "#FFF3D6", gold: "#F5B800" },
};

// Subject tag colours: soft fill + strong text.
export const SUBJECT = {
  Physics: { bg: T.blueSoft, fg: T.blue },
  Chemistry: { bg: T.greenSoft, fg: T.green },
  Biology: { bg: T.redSoft, fg: T.red },
  Mathematics: { bg: T.plumSoft, fg: T.plum },
  General: { bg: T.goldSoft, fg: T.goldDark },
};
