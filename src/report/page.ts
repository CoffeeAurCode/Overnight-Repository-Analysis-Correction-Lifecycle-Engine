// report.html: the morning report as a page. Sunrise over the same desk, what happened in one
// sentence, what to do next, then every fix with its proof. One self-contained file: no scripts and
// no network requests.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MUG_CSS, mugSvg } from "../brand/mug.ts";
import { duringText, pausedSeconds } from "../run/progress.ts";
import type { IssueRecord } from "../run/state.ts";
import { anyConfirm, attemptLine, duration, evidenceLine, lastAttempt, minutes, model, openPr, patchLink, tierUsage, type ReportInput } from "./morning.ts";
import { reviewAttempt } from "./review.ts";
import { kindOf, laterReason } from "./plain.ts";
import { attemptTeamNotes } from "./team.ts";
import { NO_PROOF, SCAN_FAILED, sentence, whyStopped } from "./words.ts";

const esc = (text: unknown) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Links only ever point at web pages, whatever a tool put in the data. */
const link = (href: string, html: string, attrs = "") => (/^https?:\/\//i.test(href) ? `<a href="${esc(href)}"${attrs}>${html}</a>` : `<span${attrs}>${html}</span>`);
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const place = (i: { file: string; line?: number }) => `${esc(i.file)}${i.line ? `:${i.line}` : ""}`;
const plainText = (text: string) => esc(text.replace(/`/g, ""));
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? esc(iso) : `<time datetime="${esc(iso)}">${d.toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</time>`;
};

let font: string | undefined;
function fontFace(): string {
  if (font === undefined) {
    try {
      font = `@font-face{font-family:Montserrat;font-weight:500 900;font-display:swap;src:url(data:font/woff2;base64,${readFileSync(join(import.meta.dirname, "..", "brand", "montserrat-latin.woff2")).toString("base64")}) format("woff2")}`;
    } catch {
      font = ""; // the system font does the job
    }
  }
  return font;
}

function proof(item: IssueRecord): string {
  const a = lastAttempt(item);
  const e = a?.evidence;
  const parts: string[] = [];
  if (e?.diff) parts.push(`${count(e.diff.added, "line")} added, ${e.diff.removed} removed.`);
  if (e?.tests) parts.push(!e.tests.configured ? "No tests set up." : !e.tests.ran ? "The tests could not run." : `${count(e.tests.total, "test")} ran, ${e.tests.newlyFailing.length} newly failing.`);
  if (e?.sonar?.ok) {
    const t = e.sonar.target;
    parts.push(`SonarQube: ${t ? `this problem in this file went from ${t.before} to ${t.after}` : e.sonar.targetFixed ? "the problem is gone" : "the problem is still there"}, ${e.sonar.newIssues.length} new.`);
  } else if (e?.sonar) parts.push(SCAN_FAILED);
  return esc(parts.join(" "));
}

function table(head: string[], rows: (string | number)[][]): string {
  return `<div class="wide"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${typeof c === "number" ? c.toLocaleString("en") : c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

export function renderHtml(input: ReportInput): string {
  const { state, ledger, metrics } = input;
  const m = model(state);
  const baselines = state.baselines ?? []; // runs from before re-sync existed have none
  const ended = state.finishedAt ?? ledger.lastAt ?? input.generatedAt;
  const n = m.verified.length;
  const notStarted = state.stopReason?.startsWith("preflight failed") ?? false;
  const prs = m.verified.map((item) => ({ item, pr: openPr(item) })).filter((x) => x.pr).sort((a, b) => a.pr!.number - b.pr!.number);

  // Fixes of the same kind sit together; security first, then the biggest groups.
  const groups = new Map<string, { kind: ReturnType<typeof kindOf>; items: IssueRecord[]; security: boolean }>();
  for (const item of m.verified) {
    const kind = kindOf(item);
    const g = groups.get(kind.title) ?? { kind, items: [], security: false };
    g.items.push(item);
    g.security ||= item.qualities.includes("SECURITY");
    groups.set(kind.title, g);
  }
  const ordered = [...groups.values()].sort((a, b) => Number(b.security) - Number(a.security) || b.items.length - a.items.length);
  const security = ordered.filter((g) => g.security).reduce((k, g) => k + g.items.length, 0);

  const head = notStarted ? "I couldn’t start." : n ? `Morning. I fixed ${count(n, "problem")} while you slept.` : "Morning. No fix made it through.";
  const say = notStarted
    ? `${esc(state.stopReason!.replace(/^preflight failed: /, "These checks failed: "))}. Fix them and run me again. Nothing was changed.`
    : n
      ? `${n === 1 ? "It’s a pull request" : "Each one is its own pull request"}. Next: read ${n === 1 ? "it, and merge it if you agree" : "them, and merge the ones you agree with"}.${security && security < n ? ` Start with the ${security === 1 ? "security fix" : `${security} security fixes`}.` : ""}`
      : m.escalated.length
        ? `I couldn’t prove ${count(m.escalated.length, "fix", "fixes")} right or wrong, so ${m.escalated.length === 1 ? "it needs" : "they need"} you. Nothing is merged.`
        : m.underReview.length
          ? `${count(m.underReview.length, "fix", "fixes")} passed every check, but I got no second opinion, so ${m.underReview.length === 1 ? "it is" : "they are"} waiting for you. Nothing is merged.`
          : "Nothing passed every check, so nothing was pushed. The reasons are below.";
  const mood = n ? "happy" : notStarted || state.stopReason?.startsWith("of an error") ? "oops" : "think";

  const fixes = ordered
    .map(
      ({ kind, items }) => `<section class="g"><div class="gh"><h3>${esc(kind.title)}</h3><b>${count(items.length, "fix", "fixes")}</b><p>${esc(kind.about)}</p>${kind.careful ? `<p class="slow">${esc(kind.careful)}</p>` : ""}</div><ul>${items
        .map((i) => {
          const pr = openPr(i);
          const team = lastAttempt(i) ? attemptTeamNotes(lastAttempt(i)!) : [];
          return `<li>${pr ? link(pr.url, `#${pr.number}`, ' class="pr"') : '<span class="pr">?</span>'}<div><p class="m">${esc(i.message)}</p><code>${place(i)}</code><p class="proof">${proof(i)} ${link(i.issueUrl, "See the problem")}</p>${team.length ? `<p class="proof">${plainText(team.join(" "))}</p>` : ""}</div></li>`;
        })
        .join("")}</ul></section>`
    )
    .join("");

  const story = (item: IssueRecord) => {
    const pr = openPr(item);
    const said = new Set<string>();
    const why = whyStopped(item.finalReasons, said);
    const others = why?.others.length ? `<ul class="why">${why.others.map((r) => `<li>${plainText(r)}</li>`).join("")}</ul>` : "";
    const tries = item.attempts
      .map((a) => {
        const line = sentence(attemptLine(a, said));
        const team = attemptTeamNotes(a, said);
        return `<li>${a.counted ? "" : "(not counted) "}${plainText(line)} ${plainText(evidenceLine(a))}${team.length ? `<br>${plainText(team.join(" "))}` : ""}</li>`;
      })
      .join("");
    return `<li><p class="m">${esc(item.message)}</p><code>${place(item)}</code>${why ? `<p class="proof">${plainText(why.line)}</p>` : ""}<details class="tries"><summary>What I tried (${item.attempts.length})</summary>${others}<ol>${tries}</ol></details><p class="proof">${link(item.issueUrl, "See the problem")}${pr ? `, ${link(pr.url, `draft pull request #${pr.number}`)}` : ""}</p></li>`;
  };
  const reviewStories = (items: IssueRecord[]) =>
    `<ul class="stories">${items
      .map((item) => {
        const a = reviewAttempt(item)!;
        const said = new Set<string>();
        const why = whyStopped(item.finalReasons, said);
        const team = attemptTeamNotes(a, said);
        return `<li><p class="m">${esc(item.message)}</p><code>${place(item)}</code><p class="proof">${plainText(why ? [why.line, ...why.others].join(" ") : "")}</p><p class="proof">${proof(item)} <a href="${esc(encodeURI(patchLink(item, a)))}">The change (repair.patch)</a>, ${link(item.issueUrl, "See the problem")}</p>${team.length ? `<p class="proof">${plainText(team.join(" "))}</p>` : ""}</li>`;
      })
      .join("")}</ul>`;
  const stories = (items: IssueRecord[]) => `<ul class="stories">${items.map(story).join("")}</ul>`;

  const later = new Map<string, { about: string; items: { file: string; line?: number; rule: string; issueUrl: string; pullRequests?: { number: number; url: string }[] }[] }>();
  for (const d of state.deferred) {
    const r = laterReason(d.reason);
    const key = r.title === "Outside my limits" ? `${r.title}\n${r.about}` : r.title;
    const g = later.get(key) ?? { about: r.about, items: [] };
    g.items.push(d);
    later.set(key, g);
  }
  if (m.notReached.length) later.set("I ran out of time", { about: "These were next in line when the run stopped.", items: m.notReached });
  const leftCount = state.deferred.length + m.notReached.length;
  const left = [...later.entries()]
    .sort((a, b) => b[1].items.length - a[1].items.length)
    .map(([title, g]) => `<details><summary><b>${g.items.length}</b><span><strong>${esc(title.split("\n")[0])}</strong>${esc(g.about)}</span></summary><ul>${g.items.map((x) => `<li>${link(x.issueUrl, place(x))} <span>${esc(x.rule)}${x.pullRequests?.length ? `, ${x.pullRequests.map((pr) => link(pr.url, `pull request #${pr.number}`)).join(", ")}` : ""}</span></li>`).join("")}</ul></details>`)
    .join("");

  const pauses = (state.pauses ?? []).filter((p) => p.resumedAt);
  const paused = pauses.length
    ? `<h2>Paused ${count(pauses.length, "time")}</h2><p class="lead gap">I stopped and went on from the same point. ${pauses.length === 1 ? "The break" : "The breaks"} took ${esc(duration(pausedSeconds(pauses)))}, which didn’t count as working time.</p>${table(["Stopped", "Back", "Away for", "Why", "In the middle of"], pauses.map((p) => [when(p.pausedAt), when(p.resumedAt!), esc(duration((Date.parse(p.resumedAt!) - Date.parse(p.pausedAt)) / 1000)), p.kind === "pause" ? "Paused by you" : "Crash or hard stop", esc(duringText(p.during))]))}`
    : "";
  const known = state.baseline?.tests?.failing ?? 0;
  const technical = [
    `<p>Run <code>${esc(state.runId)}</code>, ${when(state.startedAt)} to ${when(ended)}. ${state.stopReason ? `Stopped because ${esc(state.stopReason)}.` : ""} Pull requests went to <code>${esc(state.target.prRepo)}</code>.</p>`,
    baselines.length
      ? `<h3>Commits I worked from</h3>${table(["Commit", "Message", "Problems", "Tests", "SonarQube analysis"], baselines.map((b) => [`<code>${esc(b.sha.slice(0, 12))}</code>`, esc(b.subject), b.openIssues, b.tests?.ran ? `${b.tests.total.toLocaleString("en")} run ${b.tests.runs}×, ${b.tests.failing} already failing` : "did not run", `<code>${esc(b.analysisId ?? "?")}</code>`]))}`
      : "",
    `<h3>Models</h3>${table(["Model tier", "Requests", "Fixes tried", "At the end"], tierUsage(state).map((t) => [esc(t.name), t.requests, t.repairs, esc(t.status)]))}`,
    metrics?.tiers.length ? table(["Model tier", "Runs", "Tokens in", "From cache", "Tokens out", "Limit hits"], metrics.tiers.map((t) => [esc(t.tier), t.runs, t.inputTokens, t.cachedInputTokens, t.outputTokens, t.limitHits])) : "",
    metrics?.steps.length ? `<h3>Where the time went</h3>${table(["Step", "Times", "Total", "Longest", "Failed"], metrics.steps.map((s) => [esc(s.step), s.count, minutes(s.totalMs), minutes(s.maxMs), s.failures]))}<p>Waited ${minutes(metrics.waitedMs)} across ${count(metrics.waits, "break")}.</p>` : "",
    `<h3>Log</h3><p><code>${esc(input.ledgerPath)}</code></p><p>Last hash <code>${esc(ledger.headHash)}</code>, written by ${count(ledger.writers.length, "process", "processes")}${state.resumes.length ? `, resumed ${count(state.resumes.length, "time")}` : ""}.</p>`
  ].join("");

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ORACLE morning report: ${esc(state.target.repo)}</title><style>${fontFace()}
${MUG_CSS}
${PAGE_CSS}</style></head><body><main><div class="room"><header><span><span class="brand">ORACLE<i>.</i></span> <span class="tag">Fixes code problems while you sleep</span></span><span>${esc(state.target.repo)}, ${when(ended)}</span></header>
<section class="scene"><div class="win"><div class="sun"></div><svg class="city" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path fill="#3b2230" d="M0 120V60H30V40H62V72H80V20H112V66H136V48H170V80H188V30H206V14H214V30H236V70H262V44H300V76H318V56H352V34H378V64H400V120Z"/></svg></div><div class="glow"></div>
<div class="talk"><h1>${esc(head)}</h1><p class="say">${say}</p>${n ? `<p class="warn">${n === 1 ? "It passed your checks and a fresh scan. That doesn’t prove it’s right" : "They all passed your checks and a fresh scan. That doesn’t prove they’re right"}, so read before you merge.</p><a class="btn" href="#fixes">See the ${n === 1 ? "fix" : `${n} fixes`}</a>` : ""}</div><div class="buddy">${mugSvg(mood)}</div></section>
<section class="desk">${prs.length ? `<nav class="notes" aria-label="Pull requests">${prs.map(({ item, pr }) => link(pr!.url, String(pr!.number), ` title="${esc(item.message)}"`)).join("")}</nav>` : ""}<p class="tally">${n} to review, ${m.failed.length} thrown away, ${m.escalated.length ? `${m.escalated.length} need you, ` : ""}${m.underReview.length ? `${m.underReview.length} under review, ` : ""}${leftCount} left for later</p></section></div>
<div class="body">
${n ? `<h2 id="fixes">${count(n, "fix", "fixes")}, waiting for you</h2><p class="lead">Nothing is merged. Every fix had to make its problem disappear from SonarQube, add no new ones, break no test that worked before, and stay inside the files I planned.${anyConfirm(state) ? ` ${NO_PROOF}` : ""}</p>${fixes}` : ""}
${notStarted ? "" : `<h2>Thrown away</h2>${m.failed.length ? `<p class="lead">I tried these and they didn’t pass. Nothing was pushed.</p>${stories(m.failed)}` : `<p class="lead">Nothing${n ? ". Every fix I finished passed its checks, which is good but not a guarantee" : ""}.</p>`}
<h2>Needs you</h2>${m.escalated.length ? `<p class="lead">I couldn’t prove these right or wrong, so they’re yours to judge.${!n && anyConfirm(state) ? ` ${NO_PROOF}` : ""}</p>${stories(m.escalated)}` : `<p class="lead">Nothing got stuck.${n ? " Your only job is reading the pull requests." : ""}</p>`}
	${m.underReview.length ? `<h2>Fix under review</h2><p class="lead">The tests and SonarQube passed, but I got no second opinion on ${m.underReview.length === 1 ? "this fix" : "these fixes"}, so no pull request was opened. The change is in the patch file.</p>${reviewStories(m.underReview)}` : ""}
<h2>${leftCount ? `${leftCount} left for later` : "Left for later"}</h2><p class="lead gap">${leftCount ? "I didn’t fix these. Here’s why." : "Nothing."}</p>${left}`}
${paused}
<h2>Can you trust this report?</h2><p class="lead">Every step was written to a log where each line locks the one before it, so edits show up. ${ledger.ok ? "This one is intact." : `<strong class="broken">This one is broken: ${esc(ledger.errors.slice(0, 3).join("; "))}</strong>`}</p>
<div class="log"><p><b>${esc(duration(ledger.spanSeconds))}</b>from first to last event</p><p><b>${ledger.entries.toLocaleString("en")}</b>events logged</p>${ledger.longestGap ? `<p><b>${esc(duration(ledger.longestGap.seconds))}</b>longest quiet stretch</p>` : ""}</div>
<p class="lead">Check it yourself with <code>oracle verify-log</code>. Pull request times come from GitHub and scan dates from SonarQube, not from me.${known ? ` ${count(known, "test")} already failed before I started, so ${known === 1 ? "it was" : "they were"} not counted against any fix.` : ""}</p>
<details class="tech"><summary><strong>Technical details</strong></summary>${technical}</details>
</div></main></body></html>`;
}

const PAGE_CSS = `
:root{--ink:#0b0909;--cream:#f6ede0;--dim:#b9aa9b;--red:#f5222d;--coffee:#d98a48;--line:#38302c;--px:clamp(20px,5vw,72px)}*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;background:var(--ink);color:var(--cream);font:500 16px/1.55 Montserrat,system-ui,sans-serif}h1,h2,h3{margin:0;font-weight:900;letter-spacing:-.025em;line-height:1.08;text-wrap:balance}p{margin:0}a{color:var(--cream);text-underline-offset:3px}a:focus-visible,summary:focus-visible{outline:2px solid var(--red);outline-offset:3px}
code{font:14px "Cascadia Code",Consolas,ui-monospace,monospace;color:var(--coffee);overflow-wrap:anywhere}.brand{font-weight:900;letter-spacing:.16em;color:var(--cream)}.brand i{color:var(--red);font-style:normal}.tag{margin-left:12px}
.room{min-height:min(100vh,1000px);display:grid;grid-template-rows:auto 1fr auto;overflow:hidden}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 20px;padding:22px var(--px);color:var(--dim)}
.scene{position:relative;display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:4vw;padding:0 var(--px);align-items:end}.talk{align-self:center;padding-bottom:36px;position:relative;z-index:2}h1{font-size:clamp(34px,4.3vw,64px)}.say{font-size:clamp(17px,1.4vw,21px);color:var(--dim);margin-top:18px;max-width:33em;overflow-wrap:anywhere}.warn{margin-top:14px;font-weight:600;max-width:33em}
.btn{display:inline-block;margin-top:24px;background:var(--cream);color:var(--ink);font-weight:800;text-decoration:none;padding:13px 22px;border-radius:8px;transition:transform 160ms ease-out}.btn:active{transform:scale(.97)}
.win{position:absolute;right:var(--px);top:0;width:44%;bottom:19%;border:10px solid #3a2c26;border-radius:6px;background:linear-gradient(#35466b,#a8637a 45%,#f0a05c 78%,#ffd08a);overflow:hidden}.win:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent calc(50% - 4px),#3a2c26 0 calc(50% + 4px),transparent 0)}
.sun{position:absolute;left:66%;bottom:24%;width:96px;height:96px;border-radius:50%;background:#fff0c4;box-shadow:0 0 90px 30px #ffdf9a}@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}.sun{animation:rise 1.8s cubic-bezier(.23,1,.32,1) both}}@keyframes rise{from{transform:translateY(110px)}}.city{position:absolute;bottom:0;width:100%;height:42%}
.glow{position:absolute;inset:0;background:radial-gradient(45% 80% at 74% 60%,#f0a05c30,transparent);pointer-events:none}.buddy{position:relative;width:min(100%,540px,calc((100vh - 300px)*1.12));min-width:200px;justify-self:center;margin-bottom:-26px;z-index:2}
.desk{position:relative;z-index:1;background:linear-gradient(#6a3d22,#3a2213 12px,#22140b);border-top:4px solid #a4643a;padding:36px var(--px) 28px;display:flex;flex-wrap:wrap;gap:18px 5vw;align-items:center}.notes{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 420px}.notes>*{width:36px;height:36px;background:var(--cream);color:var(--ink);border-radius:3px;text-decoration:none;font-weight:800;font-size:13px;display:grid;place-items:center}@media(hover:hover){.notes a:hover{background:var(--red);color:#fff}}.tally{font-weight:700}
.body{max-width:1120px;margin:auto;padding:80px var(--px) 100px}h2{font-size:clamp(28px,3vw,42px);margin:88px 0 14px}.body>h2:first-child{margin-top:0}.lead{color:var(--dim);max-width:42em}.gap{margin-bottom:26px}.broken{color:#ff7a7a}
.g{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.9fr);gap:20px 48px;padding:34px 0;border-top:1px solid var(--line);margin-top:34px}.g+.g{margin-top:0}.gh h3{font-size:23px}.gh b{color:var(--coffee);display:block;margin:6px 0 10px}.gh p{color:var(--dim)}.gh .slow{color:var(--cream);font-weight:600;margin-top:12px}
ul{list-style:none;margin:0;padding:0}.g li{display:grid;grid-template-columns:58px minmax(0,1fr);gap:14px;padding:14px 0;border-bottom:1px solid #231d1a}.g li:first-child{padding-top:0}.g li:last-child{border:0}.pr{font-weight:900;font-size:20px}.m{font-weight:600;overflow-wrap:anywhere}.proof{color:var(--dim);font-size:14.5px;margin-top:3px;overflow-wrap:anywhere}
.stories{margin-top:26px}.stories>li{padding:20px 0;border-top:1px solid var(--line)}.tries{border:0;margin:6px 0}.tries summary{display:list-item;list-style:disclosure-closed inside;padding:4px 0;color:var(--dim);font-size:14.5px}.tries[open] summary{list-style-type:disclosure-open}.stories ol{margin:10px 0;padding-left:22px;color:var(--dim);font-size:14.5px;overflow-wrap:anywhere}.tries ul{columns:1;list-style:disc;margin:10px 0;padding:0 0 0 22px;color:var(--dim);font-size:14.5px}
details{border-top:1px solid var(--line)}summary{display:grid;grid-template-columns:80px minmax(0,1fr);gap:14px;padding:20px 0;cursor:pointer;list-style:none;align-items:start}summary::-webkit-details-marker{display:none}summary b{font-size:36px;font-weight:900;line-height:1}summary span{color:var(--dim)}summary strong{display:block;color:var(--cream);font-size:18px}summary strong:after{content:" (show)";font-weight:500;font-size:14px;color:var(--dim)}details[open]>summary strong:after{content:" (hide)"}details ul{columns:2;column-gap:40px;padding:0 0 24px 94px;font-size:14px}details li{break-inside:avoid;padding:3px 0;overflow-wrap:anywhere}details li span{color:var(--dim)}
.log{display:flex;flex-wrap:wrap;gap:20px 64px;margin:26px 0;font-weight:600}.log b{display:block;font-size:32px;font-weight:900}
.tech{margin-top:64px;color:var(--dim);font-size:14.5px}.tech summary{display:block}.tech h3{color:var(--cream);font-size:18px;margin:28px 0 8px}.wide{overflow-x:auto;margin-bottom:14px}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #231d1a;padding:7px 14px 7px 0;vertical-align:top}th{color:var(--cream);font-weight:600}
@media(max-width:820px){.tag{display:block;margin:0}.scene,.g{grid-template-columns:minmax(0,1fr)}.win{width:auto;left:20px;right:20px;top:auto;height:270px;bottom:40px}.buddy{width:270px;margin-top:56px}.notes{flex-basis:100%}details ul{columns:1;padding-left:0}h2{margin-top:64px}}
`;
