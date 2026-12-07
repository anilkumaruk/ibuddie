import { useState, useRef, useEffect } from "react";
import { Target, Check, RotateCcw, ChevronLeft, ChevronRight, ArrowRight, Timer, Brain, TrendingUp, CalendarDays, Sparkles } from "lucide-react";
import { T, SUBJECT } from "../theme.js";
import { Card, Tag, Button, ProgressBar, EmptyState } from "../ui/kit.jsx";

// Study Plan (REDESIGN_SPEC.md §5, page 10 #18; laptop page 13). Phones/tablets: exam
// countdown pill, a week strip with real dates, "Today · x of y done" and the day's task
// checklist, where each task links to the feature it's about. Laptop: a 7-column week
// calendar, the selected day's checklist, and Study With Me / Revision / Rank Predictor cards.
// The plan itself (generation, saved progress, exam date) is App's, unchanged.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const DAY_MS = 86400000;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Which feature a plan task is about, from its wording. Falls back to asking the mentor.
const LINKS = [
  [/mock|timed test|full test/i, "mocktest", "Practice"],
  [/pyq|previous[- ]year|past paper/i, "pyq", "Practice"],
  [/viva|oral/i, "voiceviva", "Practice"],
  [/formula/i, "formulas", "Topics"],
  [/trick|shortcut|mnemonic/i, "tricks", "Topics"],
  [/revis|recall|review/i, "revision", "Topics"],
  [/lecture|video|watch/i, "ailecture", "Lectures"],
  [/focus|pomodoro|study session/i, "studywithme", "Lectures"],
];
function linkOf(task) {
  for (const [re, view, group] of LINKS) if (re.test(task)) return { view, group };
  return { view: null, group: "Ask iBuddie" };
}

const SHORT = { Physics: "Phy", Chemistry: "Chem", Biology: "Bio", Mathematics: "Math" };
const short = (s) => SHORT[s] || (!s || /mix|all|full/i.test(s) ? "Mix" : s.slice(0, 4));

function DayTag({ subject }) {
  const c = SUBJECT[subject] || SUBJECT.General;
  return <Tag bg={c.bg} fg={c.fg}>{short(subject)}</Tag>;
}

function TaskRow({ task, done, onToggle, onOpen }) {
  const link = linkOf(task);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: `1px solid ${T.rule}` }}>
      <button
        onClick={onToggle}
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Mark "${task}" not done` : `Mark "${task}" done`}
        style={{ width: 44, height: 44, margin: "-8px -6px -8px -10px", border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
      >
        <span style={{ width: 22, height: 22, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: done ? T.green : "transparent", border: done ? "none" : `1.5px solid ${T.rule2}` }}>
          {done && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
        </span>
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, lineHeight: "19px", fontWeight: 500, color: done ? T.ink3 : T.ink, textDecoration: done ? "line-through" : "none" }}>{task}</div>
        <div style={{ fontSize: 11.5, color: T.ink3, marginTop: 2 }}>{link.group}</div>
      </div>
      <button
        onClick={() => onOpen(link.view, task)}
        aria-label={link.view ? `Open ${link.group}` : "Ask iBuddie about this"}
        style={{ width: 36, height: 36, borderRadius: 10, border: `1px solid ${T.rule}`, background: T.card, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
      >
        <ArrowRight size={15} color={T.ink2} />
      </button>
    </div>
  );
}

function DayDetail({ day, date, completed, onToggle, onOpen }) {
  const tasks = day.tasks || [];
  const done = tasks.filter((_, ti) => completed[`${day.day}-${ti}`]).length;
  const isToday = date.toDateString() === new Date().toDateString();
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>{isToday ? "Today" : `${WEEKDAY[date.getDay()]} ${date.getDate()}`} · {done} of {tasks.length} done</div>
        {day.timeEstimate && <div style={{ fontSize: 12, color: T.ink3, flexShrink: 0 }}>~{day.timeEstimate}</div>}
      </div>
      <ProgressBar value={tasks.length ? done / tasks.length : 0} color={T.green} style={{ marginBottom: 12 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 2 }}>
        <DayTag subject={day.subject} />
        {day.difficulty && <Tag bg={T.sunk} fg={T.ink2}>{day.difficulty}</Tag>}
        <span style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{day.topic || day.focus}</span>
      </div>
      <div>
        {tasks.map((task, ti) => (
          <TaskRow key={ti} task={task} done={!!completed[`${day.day}-${ti}`]} onToggle={() => onToggle(day.day, ti)} onOpen={onOpen} />
        ))}
      </div>
      {day.note && <div style={{ fontSize: 12.5, lineHeight: "18px", color: T.ink3, fontStyle: "italic", marginTop: 10 }}>{day.note}</div>}
    </div>
  );
}

function SideCard({ icon: Icon, title, children, action, onAction, dark }) {
  return (
    <div style={{ background: dark ? T.ink : T.card, color: dark ? T.paper : T.ink, border: dark ? "none" : `1px solid ${T.rule}`, borderRadius: T.radius.lg, padding: 16 }}>
      <div style={{ ...label, color: dark ? T.gold : T.ink3, display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}><Icon size={13} /> {title}</div>
      {children}
      {action && (
        <button onClick={onAction} style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 10, padding: 0, border: "none", background: "transparent", color: dark ? T.gold : T.goldDark, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          {action} <ArrowRight size={14} />
        </button>
      )}
    </div>
  );
}

export default function StudyPlan(props) {
  const {
    bp, exam, step, examDate, onExamDate, onContinue, onChangeDate,
    plan, generatedAt, completed, onToggle, selectedDay, onSelectDay,
    weakTopics, onGenerate, focus, onFocus, onOpen,
    session, revisionDue, onGo,
  } = props;
  const wide = bp === "laptop";
  const daysLeft = examDate ? Math.ceil((new Date(examDate) - new Date()) / DAY_MS) : null;
  const pill = daysLeft != null && daysLeft > 0 && (
    <span style={{ display: "inline-flex", alignItems: "center", height: 28, padding: "0 11px", borderRadius: 999, background: T.goldSoft, border: "1px solid #E5CF91", color: T.goldDark, fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" }}>
      {exam} · {daysLeft} day{daysLeft === 1 ? "" : "s"}
    </span>
  );
  const title = (extra) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "2px 0 14px", flexWrap: "wrap" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: 0, flex: 1 }}>Study plan</h1>
      {pill}
      {extra}
    </div>
  );

  // 1. Exam date
  if (!examDate || step === "setup") {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}>
        {title()}
        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <CalendarDays size={20} color={T.goldDark} />
            <div style={{ fontSize: 16, fontWeight: 700, color: T.ink }}>When is your {exam} exam?</div>
          </div>
          <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink3, marginBottom: 14 }}>Your plan counts down to it and is built from the topics you've found hardest.</div>
          <input
            type="date"
            value={examDate}
            onChange={(e) => onExamDate(e.target.value)}
            aria-label="Exam date"
            style={{ width: "100%", boxSizing: "border-box", height: 46, padding: "0 12px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: T.ink, fontFamily: "inherit", marginBottom: 14 }}
          />
          <Button full disabled={!examDate} onClick={onContinue}>Continue <ArrowRight size={16} /></Button>
        </Card>
      </div>
    );
  }

  // 2. Generating
  if (step === "loading") {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", width: "100%" }}>
        {title()}
        <EmptyState icon={Sparkles} text="Building your personalised study plan…" />
      </div>
    );
  }

  // 3. Before a plan exists: what the plan will be built from
  if (step !== "plan") {
    const passed = new Date(examDate) <= new Date();
    const entries = Object.entries(weakTopics);
    return (
      <div style={{ maxWidth: 520, margin: "0 auto", width: "100%" }}>
        {title()}
        {passed ? (
          <EmptyState icon={CalendarDays} text="Your exam date has passed." action="Update your exam date" onAction={onChangeDate} />
        ) : entries.length === 0 ? (
          <EmptyState icon={Target} text="Ask a few doubts or take a mock test first — your plan is built from the topics you've actually struggled with, and there's no history yet." action="Ask a doubt" onAction={() => onGo("doubt")} />
        ) : (
          <>
            <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink3, marginBottom: 12 }}>From your doubts and mock tests, these are the topics you need most:</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
              {entries.map(([subj, topics]) => (
                <Card key={subj} style={{ padding: 14 }}>
                  <div style={{ marginBottom: 8 }}><DayTag subject={subj} /></div>
                  {topics.map((t) => (
                    <div key={t.topic} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0" }}>
                      <span style={{ flex: 1, fontSize: 14, color: T.ink }}>{t.topic}</span>
                      <span style={{ fontSize: 11.5, color: T.ink3 }}>{t.count}×</span>
                    </div>
                  ))}
                </Card>
              ))}
            </div>
            <Button full onClick={onGenerate}><Sparkles size={16} /> Generate my study plan</Button>
          </>
        )}
        {!passed && <button onClick={onChangeDate} style={{ display: "block", margin: "14px auto 0", border: "none", background: "transparent", color: T.ink3, fontSize: 13, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit" }}>Change exam date</button>}
      </div>
    );
  }

  // 4. The plan
  const start = new Date(generatedAt || Date.now());
  start.setHours(0, 0, 0, 0);
  const dateOf = (d) => new Date(start.getTime() + (d.day - 1) * DAY_MS);
  const todayNo = Math.floor((Date.now() - start.getTime()) / DAY_MS) + 1;
  const selected = plan.find((d) => d.day === selectedDay) || plan.find((d) => d.day === todayNo) || plan[0];
  const dayDone = (d) => (d.tasks || []).filter((_, ti) => completed[`${d.day}-${ti}`]).length;

  const regenerate = (
    <Button variant="ghost" onClick={() => { if (window.confirm("Make a new plan? Your ticks on this one will be cleared.")) onGenerate(); }} style={{ height: 36, padding: "0 12px", fontSize: 13 }}>
      <RotateCcw size={14} aria-hidden="true" /> {wide ? "Regenerate" : <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Regenerate plan</span>}
    </Button>
  );

  const focusCard = focus && (
    <SideCard icon={Target} title="Weakest topic" action="Start now" onAction={onFocus}>
      <div style={{ fontSize: 14.5, fontWeight: 600 }}>{focus.topic}</div>
      <div style={{ fontSize: 12.5, color: T.ink3, marginTop: 2 }}>{focus.subject} · from your doubts and mock tests</div>
    </SideCard>
  );

  if (!wide) return <PhoneView {...{ plan, dateOf, todayNo, selected, onSelectDay, dayDone, completed, onToggle, onOpen, title, regenerate, focusCard, onChangeDate }} />;

  return <WeekView {...{ plan, dateOf, todayNo, selected, onSelectDay, dayDone, completed, onToggle, onOpen, title, regenerate, session, revisionDue, onGo, focusCard, onChangeDate }} />;
}

function PhoneView({ plan, dateOf, todayNo, selected, onSelectDay, dayDone, completed, onToggle, onOpen, title, regenerate, focusCard, onChangeDate }) {
  const selRef = useRef(null);
  useEffect(() => { selRef.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, [selected?.day]);
  return (
      <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
        {title(regenerate)}
        <div role="tablist" aria-label="Plan days" style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 16, scrollbarWidth: "none" }}>
          {plan.map((d) => {
            const date = dateOf(d);
            const on = d.day === selected?.day;
            const isToday = d.day === todayNo;
            const full = (d.tasks?.length || 0) > 0 && dayDone(d) === d.tasks.length;
            return (
              <button
                key={d.day}
                ref={on ? selRef : undefined}
                role="tab"
                aria-selected={on}
                onClick={() => onSelectDay(d.day)}
                style={{ flexShrink: 0, width: 46, padding: "7px 0 6px", borderRadius: 12, cursor: "pointer", fontFamily: "inherit", textAlign: "center", background: on ? T.ink : T.card, border: `1px solid ${on ? T.ink : isToday ? T.gold : T.rule}`, color: on ? T.paper : T.ink }}
              >
                <div style={{ fontSize: 10.5, color: on ? "rgba(242,239,231,.7)" : T.ink3 }}>{WEEKDAY[date.getDay()][0]}</div>
                <div style={{ fontSize: 16, fontWeight: 700, lineHeight: "22px" }}>{date.getDate()}</div>
                <div style={{ height: 6, display: "flex", justifyContent: "center", alignItems: "center" }}>
                  {full ? <Check size={10} color={on ? T.gold : T.green} strokeWidth={3} /> : isToday ? <span style={{ width: 4, height: 4, borderRadius: "50%", background: T.gold }} /> : null}
                </div>
              </button>
            );
          })}
        </div>
        {selected && <DayDetail day={selected} date={dateOf(selected)} completed={completed} onToggle={onToggle} onOpen={onOpen} />}
        {focusCard && <div style={{ marginTop: 18 }}>{focusCard}</div>}
        <button onClick={onChangeDate} style={{ display: "block", margin: "16px auto 0", border: "none", background: "transparent", color: T.ink3, fontSize: 13, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit" }}>Change exam date</button>
      </div>
  );
}

function WeekView({ plan, dateOf, todayNo, selected, onSelectDay, dayDone, completed, onToggle, onOpen, title, regenerate, session, revisionDue, onGo, focusCard, onChangeDate }) {
  const weeks = Math.ceil(plan.length / 7);
  const [week, setWeek] = useState(() => Math.min(weeks - 1, Math.max(0, Math.floor(((selected?.day || 1) - 1) / 7))));
  const days = plan.slice(week * 7, week * 7 + 7);
  const first = days[0] && dateOf(days[0]);

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto", width: "100%" }}>
      {title(regenerate)}
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "-6px 0 12px" }}>
        <span style={{ fontSize: 13, color: T.ink3, flex: 1 }}>
          {first ? `Week of ${first.getDate()} ${first.toLocaleString("en-IN", { month: "short" })}` : ""} · built from your doubts and mock tests
        </span>
        {weeks > 1 && (
          <>
            <button onClick={() => setWeek((w) => Math.max(0, w - 1))} disabled={week === 0} aria-label="Previous week" style={navBtn(week === 0)}><ChevronLeft size={16} /></button>
            <span style={{ fontSize: 12.5, color: T.ink3 }}>Week {week + 1} of {weeks}</span>
            <button onClick={() => setWeek((w) => Math.min(weeks - 1, w + 1))} disabled={week === weeks - 1} aria-label="Next week" style={navBtn(week === weeks - 1)}><ChevronRight size={16} /></button>
          </>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", border: `1px solid ${T.rule}`, borderRadius: T.radius.lg, overflow: "hidden", background: T.card, marginBottom: 16 }}>
        {Array.from({ length: 7 }).map((_, i) => {
          const d = days[i];
          if (!d) return <div key={i} style={{ borderLeft: i ? `1px solid ${T.rule}` : "none", background: T.sunk, minHeight: 150 }} />;
          const date = dateOf(d);
          const on = d.day === selected?.day;
          const isToday = d.day === todayNo;
          const total = d.tasks?.length || 0;
          const done = dayDone(d);
          return (
            <button
              key={d.day}
              onClick={() => onSelectDay(d.day)}
              aria-pressed={on}
              style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 8, minHeight: 150, padding: 10, border: "none", borderLeft: i ? `1px solid ${T.rule}` : "none", background: on ? T.goldSoft : "transparent", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
            >
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: T.ink3, textTransform: "uppercase", letterSpacing: "0.04em" }}>{WEEKDAY[date.getDay()]}</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: isToday ? T.goldDark : T.ink }}>{date.getDate()}</div>
              </div>
              <div style={{ background: T.card, border: `1px solid ${T.rule}`, borderRadius: 10, padding: 8 }}>
                <DayTag subject={d.subject} />
                <div style={{ fontSize: 12.5, lineHeight: "16px", fontWeight: 600, color: T.ink, marginTop: 5, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>{d.topic || d.focus}</div>
              </div>
              {total > 0 && (
                <div style={{ marginTop: "auto" }}>
                  <div style={{ fontSize: 11, color: done === total ? T.green : T.ink3, marginBottom: 4 }}>{done}/{total} tasks</div>
                  <ProgressBar value={done / total} color={T.green} style={{ height: 4 }} />
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Card style={{ padding: 18 }}>
          {selected && <DayDetail day={selected} date={dateOf(selected)} completed={completed} onToggle={onToggle} onOpen={onOpen} />}
        </Card>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <SideCard icon={Timer} title="Study With Me" dark action={session.status === "active" ? "Back to session" : "Start a focus session"} onAction={() => onGo("studywithme")}>
            {session.status === "active" ? (
              <div style={{ fontFamily: T.font.display, fontSize: 30, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {Math.floor(session.secondsLeft / 60)}:{String(session.secondsLeft % 60).padStart(2, "0")}
                <span style={{ fontSize: 13, fontWeight: 500, color: "rgba(242,239,231,.65)", marginLeft: 8 }}>{session.paused ? "paused" : "left"}</span>
              </div>
            ) : (
              <div style={{ fontSize: 14, color: "rgba(242,239,231,.8)" }}>A focus timer for today's tasks — ask the mentor if you get stuck.</div>
            )}
          </SideCard>
          <SideCard icon={Brain} title="Revision reminders" action={revisionDue ? "Revise now" : "Open revision"} onAction={() => onGo("revision")}>
            <div style={{ fontSize: 14.5, fontWeight: 600 }}>{revisionDue ? `${revisionDue} topic${revisionDue === 1 ? "" : "s"} due` : "Nothing due right now"}</div>
          </SideCard>
          {focusCard}
          <SideCard icon={TrendingUp} title="Rank predictor" action="Estimate my rank" onAction={() => onGo("rankpredictor")}>
            <div style={{ fontSize: 13.5, color: T.ink2 }}>See the rank range your expected score points to.</div>
          </SideCard>
          <button onClick={onChangeDate} style={{ alignSelf: "flex-start", border: "none", background: "transparent", color: T.ink3, fontSize: 13, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", padding: 0 }}>Change exam date</button>
        </div>
      </div>
    </div>
  );
}

const navBtn = (disabled) => ({ width: 32, height: 32, borderRadius: 10, border: `1px solid ${T.rule}`, background: T.card, color: disabled ? T.rule2 : T.ink2, cursor: disabled ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" });
