import { STORED_PYQ_PAPERS } from "./pyqPapers.js";
import { setLabel } from "../../lib/pyqQuestions.js";

// Which syllabus chapter each stored real question belongs to — one entry per question, same
// order as STORED_PYQ_PAPERS[paperKey]. Names match PUC_SYLLABUS exactly (checked by
// lib/pyqChapters.test.js). Add a list here whenever a new real paper is added.
export const PYQ_CHAPTERS = {
  NEET_2026_Physics_50: [
    "Work, Energy and Power", // 0
    "Kinetic Theory", // 1
    "Electromagnetic Induction and AC", // 2
    "Waves", // 3
    "Electromagnetic Induction and AC", // 4
    "Kinematics", // 5
    "Atoms and Nuclei", // 6
    "Dual Nature of Matter and Radiation", // 7
    "Electrostatics", // 8
    "Mechanical Properties of Solids and Fluids", // 9
    "Magnetic Effects of Current and Magnetism", // 10
    "Mechanical Properties of Solids and Fluids", // 11
    "Gravitation", // 12
    "Gravitation", // 13
    "Magnetic Effects of Current and Magnetism", // 14
    "Electronic Devices", // 15
    "Thermodynamics", // 16
    "Dual Nature of Matter and Radiation", // 17
    "Dual Nature of Matter and Radiation", // 18
    "Ray Optics and Optical Instruments", // 19
    "Electrostatics", // 20
    "Ray Optics and Optical Instruments", // 21
    "Kinematics", // 22
    "Thermal Properties of Matter", // 23
    "Oscillations", // 24
    "Physical World and Measurement", // 25
    "Motion of System of Particles and Rigid Body", // 26
    "Oscillations", // 27
    "Ray Optics and Optical Instruments", // 28
    "Electromagnetic Induction and AC", // 29
    "Motion of System of Particles and Rigid Body", // 30
    "Electromagnetic Induction and AC", // 31
    "Electrostatics", // 32
    "Electrostatics", // 33
    "Atoms and Nuclei", // 34
    "Current Electricity", // 35
    "Thermal Properties of Matter", // 36
    "Electromagnetic Waves", // 37
    "Thermodynamics", // 38
    "Atoms and Nuclei", // 39
    "Laws of Motion", // 40
    "Electronic Devices", // 41
    "Electromagnetic Waves", // 42
    "Work, Energy and Power", // 43
    "Kinetic Theory", // 44
  ],
  NEET_2026_Chemistry_50: [
    "Aldehydes, Ketones and Carboxylic Acids", // 0
    "Coordination Compounds", // 1
    "Organic Chemistry — Basic Principles", // 2
    "The p-Block Elements (Groups 13-14)", // 3
    "Biomolecules", // 4
    "Some Basic Concepts of Chemistry", // 5
    "Equilibrium", // 6
    "Classification of Elements and Periodicity", // 7
    "Solutions", // 8
    "Organic Chemistry — Basic Principles", // 9
    "Electrochemistry", // 10
    "Redox Reactions", // 11
    "Coordination Compounds", // 12
    "Thermodynamics", // 13
    "Chemical Kinetics", // 14
    "The d and f Block Elements", // 15
    "Electrochemistry", // 16
    "Some Basic Concepts of Chemistry", // 17
    "Chemical Kinetics", // 18
    "The p-Block Elements", // 19
    "Coordination Compounds", // 20
    "The d and f Block Elements", // 21
    "Coordination Compounds", // 22
    "Thermodynamics", // 23
    "Classification of Elements and Periodicity", // 24
    "Solutions", // 25
    "Haloalkanes and Haloarenes", // 26
    "The p-Block Elements (Groups 13-14)", // 27
    "Thermodynamics", // 28
    "Chemical Bonding and Molecular Structure", // 29
    "Hydrocarbons", // 30
    "Hydrocarbons", // 31
    "Coordination Compounds", // 32
    "Amines", // 33
    "Biomolecules", // 34
    "Redox Reactions", // 35
    "Aldehydes, Ketones and Carboxylic Acids", // 36
    "Hydrocarbons", // 37
    "Aldehydes, Ketones and Carboxylic Acids", // 38
    "The d and f Block Elements", // 39
    "Aldehydes, Ketones and Carboxylic Acids", // 40
    "Coordination Compounds", // 41
    "Structure of Atom", // 42
    "Aldehydes, Ketones and Carboxylic Acids", // 43
    "Chemical Bonding and Molecular Structure", // 44
  ],
  NEET_2026_Biology_50: [
    "Human Physiology", // 0
    "Diversity in Living World", // 1
    "Cell Structure and Function", // 2
    "Cell Structure and Function", // 3
    "Human Physiology", // 4
    "Cell Structure and Function", // 5
    "Cell Structure and Function", // 6
    "Cell Structure and Function", // 7
    "Human Physiology", // 8
    "Plant Physiology", // 9
    "Diversity in Living World", // 10
    "Plant Physiology", // 11
    "Structural Organisation in Animals and Plants", // 12
    "Human Physiology", // 13
    "Structural Organisation in Animals and Plants", // 14
    "Cell Structure and Function", // 15
    "Diversity in Living World", // 16
    "Cell Structure and Function", // 17
    "Plant Physiology", // 18
    "Plant Physiology", // 19
    "Diversity in Living World", // 20
    "Diversity in Living World", // 21
    "Structural Organisation in Animals and Plants", // 22
    "Plant Physiology", // 23
    "Human Physiology", // 24
    "Plant Physiology", // 25
    "Human Physiology", // 26
    "Diversity in Living World", // 27
    "Diversity in Living World", // 28
    "Structural Organisation in Animals and Plants", // 29
    "Diversity in Living World", // 30
    "Plant Physiology", // 31
    "Cell Structure and Function", // 32
    "Human Physiology", // 33
    "Diversity in Living World", // 34
    "Diversity in Living World", // 35
    "Plant Physiology", // 36
    "Cell Structure and Function", // 37
    "Reproduction", // 38
    "Diversity in Living World", // 39
    "Cell Structure and Function", // 40
    "Diversity in Living World", // 41
    "Plant Physiology", // 42
    "Cell Structure and Function", // 43
    "Structural Organisation in Animals and Plants", // 44
    "Biology and Human Welfare", // 45
    "Biotechnology and Its Applications", // 46
    "Genetics and Evolution", // 47
    "Reproduction", // 48
    "Reproduction", // 49
    "Genetics and Evolution", // 50
    "Reproduction", // 51
    "Reproduction", // 52
    "Ecology and Environment", // 53
    "Reproduction", // 54
    "Ecology and Environment", // 55
    "Genetics and Evolution", // 56
    "Human Physiology", // 57
    "Human Physiology", // 58
    "Diversity in Living World", // 59
    "Reproduction", // 60
    "Human Physiology", // 61
    "Genetics and Evolution", // 62
    "Reproduction", // 63
    "Reproduction", // 64
    "Reproduction", // 65
    "Human Physiology", // 66
    "Human Physiology", // 67
    "Genetics and Evolution", // 68
    "Genetics and Evolution", // 69
    "Ecology and Environment", // 70
    "Biotechnology and Its Applications", // 71
    "Biotechnology and Its Applications", // 72
    "Genetics and Evolution", // 73
    "Biology and Human Welfare", // 74
    "Reproduction", // 75
    "Genetics and Evolution", // 76
    "Biotechnology and Its Applications", // 77
    "Genetics and Evolution", // 78
    "Genetics and Evolution", // 79
    "Biology and Human Welfare", // 80
    "Ecology and Environment", // 81
    "Reproduction", // 82
    "Ecology and Environment", // 83
    "Genetics and Evolution", // 84
    "Biotechnology and Its Applications", // 85
    "Biology and Human Welfare", // 86
    "Ecology and Environment", // 87
    "Biology and Human Welfare", // 88
    "Biotechnology and Its Applications", // 89
  ],
};

// "NEET_2026_Physics_50" → { exam: "NEET", year: "2026", subject: "Physics", set: "50" }
export function parsePaperKey(key) {
  const m = /^([A-Za-z]+)_(\d{4})_([A-Za-z]+)_(\w+)$/.exec(String(key || ""));
  return m ? { exam: m[1], year: m[2], subject: m[3], set: m[4] } : null;
}

export const paperLabel = (key, index) => {
  const p = parsePaperKey(key);
  if (!p) return "";
  return `${p.exam} ${p.year} · ${setLabel(p.set)}${index == null ? "" : ` · Q${index + 1}`}`;
};

// Real stored questions on one chapter for this exam and subject, newest paper first. Each
// comes back with paper (its key) and index (its place in that paper).
export function realQuestionsFor({ exam, subject, chapter }, papers = STORED_PYQ_PAPERS, chapters = PYQ_CHAPTERS) {
  const out = [];
  const keys = Object.keys(chapters)
    .filter((k) => { const p = parsePaperKey(k); return p && p.exam === exam && p.subject === subject; })
    .sort((a, b) => parsePaperKey(b).year - parsePaperKey(a).year);
  for (const key of keys) {
    (chapters[key] || []).forEach((ch, index) => {
      const q = papers[key]?.[index];
      if (ch === chapter && q) out.push({ ...q, paper: key, index });
    });
  }
  return out;
}
