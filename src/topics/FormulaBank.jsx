import { useMemo, useState } from "react";
import { Search, Star, Sigma, X } from "lucide-react";
import { T } from "../theme.js";
import { Segmented, Chip, Card, EmptyState } from "../ui/kit.jsx";
import { renderFormula } from "../renderFormula.jsx";
import { FORMULA_BANK } from "../data/formulaBank.js";
import { SubjectChips } from "./ImportantTopics.jsx";

// Formula Bank (REDESIGN_SPEC.md §5, page 9 #14): search, subject chips, PUC toggle, a chapter
// picker, and formula cards (name, the formula in a mono box with a gold left border, note,
// star). Stars are kept on this device (localStorage) — the bank itself is the same curated,
// hard-coded src/data/formulaBank.js.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const YEARS = [{ value: "2nd", label: "2nd PUC" }, { value: "1st", label: "1st PUC" }];
const STAR_KEY = "ibuddie_formula_stars";
const SUBJECTS_WITH_FORMULAS = Object.keys(FORMULA_BANK);

function readStars() {
  try { return new Set(JSON.parse(localStorage.getItem(STAR_KEY) || "[]")); } catch { return new Set(); }
}

const formulaId = (subject, year, chapter, name) => `${subject}|${year}|${chapter}|${name}`;

function FormulaCard({ f, starred, onStar, chapter }) {
  return (
    <Card style={{ padding: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{f.name}</div>
          {chapter && <div style={{ fontSize: 11.5, color: T.ink3, marginTop: 1 }}>{chapter}</div>}
        </div>
        {onStar && (
          <button onClick={onStar} aria-label={starred ? "Remove star" : "Star this formula"} aria-pressed={starred} style={{ width: 32, height: 32, margin: "-6px -6px 0 0", border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Star size={17} color={starred ? T.gold : T.ink3} fill={starred ? T.gold : "none"} />
          </button>
        )}
      </div>
      <div style={{ background: T.paper, borderLeft: `3px solid ${T.gold}`, borderRadius: "4px 10px 10px 4px", padding: "10px 12px", fontFamily: T.font.mono, fontSize: 15, lineHeight: "22px", color: T.ink, overflowX: "auto" }}>
        {renderFormula(f.formula)}
      </div>
      {f.note && <div style={{ fontSize: 12, lineHeight: "17px", color: T.ink3, marginTop: 8 }}>{f.note}</div>}
    </Card>
  );
}

export default function FormulaBank({ bp, subjects, subjectId, onSubject, subjectLabel, pucYear, onPucYear, chapter, onChapter }) {
  const [query, setQuery] = useState("");
  const [stars, setStars] = useState(readStars);
  const [starredOnly, setStarredOnly] = useState(false);

  const bank = FORMULA_BANK[subjectLabel];
  const chapters = useMemo(() => Object.keys(bank?.[pucYear] || {}), [bank, pucYear]);
  const activeChapter = chapters.includes(chapter) ? chapter : chapters[0] || "";

  function toggleStar(id) {
    setStars((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem(STAR_KEY, JSON.stringify([...next])); } catch { /* storage full or blocked */ }
      return next;
    });
  }

  // Searching or "Starred" looks across every chapter of this subject + year.
  const q = query.trim().toLowerCase();
  const across = q || starredOnly;
  const items = across
    ? chapters.flatMap((ch) => (bank[pucYear][ch] || []).map((f) => ({ f, ch })))
      .filter(({ f, ch }) => (!starredOnly || stars.has(formulaId(subjectLabel, pucYear, ch, f.name))) && (!q || `${f.name} ${f.formula} ${f.note || ""} ${ch}`.toLowerCase().includes(q)))
    : (bank?.[pucYear]?.[activeChapter] || []).map((f) => ({ f, ch: activeChapter }));

  const wide = bp === "laptop";

  const list = (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ ...label, margin: "2px 2px 10px" }}>
        {across ? (starredOnly && !q ? "Starred" : `Results for "${query.trim()}"`) : activeChapter} · {items.length} formula{items.length === 1 ? "" : "s"}
      </div>
      {items.length === 0 ? (
        <EmptyState icon={starredOnly ? Star : Search} text={starredOnly && !q ? "No starred formulas yet. Tap the star on any formula to keep it here for last-minute revision." : `Nothing in ${subjectLabel} ${pucYear} PUC matches "${query.trim()}".`} />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: wide ? "repeat(auto-fill, minmax(280px, 1fr))" : "1fr", gap: 10 }}>
          {items.map(({ f, ch }) => {
            const id = formulaId(subjectLabel, pucYear, ch, f.name);
            return <FormulaCard key={id} f={f} chapter={across ? ch : null} starred={stars.has(id)} onStar={() => toggleStar(id)} />;
          })}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ maxWidth: wide ? 980 : 640, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>Formula Bank</h1>

      <div style={{ position: "relative", marginBottom: 12 }}>
        <Search size={16} color={T.ink3} style={{ position: "absolute", left: 14, top: 15, pointerEvents: "none" }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={bank ? `Search ${subjectLabel} ${pucYear} PUC formulas…` : "Search formulas…"}
          aria-label="Search formulas"
          style={{ width: "100%", boxSizing: "border-box", height: 46, padding: "0 40px 0 40px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: T.ink, fontFamily: "inherit" }}
        />
        {query && (
          <button onClick={() => setQuery("")} aria-label="Clear search" style={{ position: "absolute", right: 6, top: 7, width: 32, height: 32, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={16} color={T.ink3} />
          </button>
        )}
      </div>

      <SubjectChips subjects={subjects} value={subjectId} onChange={onSubject} only={SUBJECTS_WITH_FORMULAS} />

      {!bank ? (
        <EmptyState icon={Sigma} text={subjectId === "general" ? "Pick Physics, Chemistry or Mathematics above to browse formulas." : `${subjectLabel} is fact- and process-based rather than formula-based, so it isn't in the Formula Bank. Try Physics, Chemistry or Mathematics.`} />
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
            <Segmented options={YEARS} value={pucYear} onChange={(y) => { onPucYear(y); onChapter(""); }} size="sm" style={{ flex: "0 1 220px" }} />
            <Chip variant={starredOnly ? "gold" : undefined} onClick={() => setStarredOnly((v) => !v)} aria-pressed={starredOnly}>
              <Star size={13} fill={starredOnly ? T.gold : "none"} /> Starred
            </Chip>
          </div>

          {wide ? (
            <div style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
              <nav aria-label="Chapters" style={{ width: 240, flexShrink: 0, display: "flex", flexDirection: "column", gap: 2, position: "sticky", top: 0 }}>
                <div style={{ ...label, margin: "2px 10px 8px" }}>Chapters</div>
                {chapters.map((ch) => {
                  const on = !across && ch === activeChapter;
                  return (
                    <button key={ch} onClick={() => { onChapter(ch); setQuery(""); setStarredOnly(false); }} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 38, padding: "6px 10px", borderRadius: 10, border: "none", background: on ? T.goldSoft : "transparent", color: on ? T.goldDark : T.ink2, fontWeight: on ? 600 : 400, fontSize: 13.5, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>
                      <span style={{ flex: 1 }}>{ch}</span>
                      <span style={{ fontFamily: T.font.mono, fontSize: 11, color: T.ink3 }}>{bank[pucYear][ch].length}</span>
                    </button>
                  );
                })}
              </nav>
              {list}
            </div>
          ) : (
            <>
              {!across && (
                <select
                  value={activeChapter}
                  onChange={(e) => onChapter(e.target.value)}
                  aria-label="Chapter"
                  style={{ width: "100%", height: 44, padding: "0 12px", marginBottom: 14, borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 14, fontWeight: 600, color: T.ink, fontFamily: "inherit" }}
                >
                  {chapters.map((ch) => <option key={ch} value={ch}>{ch} ({bank[pucYear][ch].length})</option>)}
                </select>
              )}
              {list}
            </>
          )}
        </>
      )}
    </div>
  );
}
