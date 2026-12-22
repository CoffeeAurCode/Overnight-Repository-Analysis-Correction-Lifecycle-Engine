// The Coffee Aur Code mug as one self-contained SVG. The mood picks the pose; the motion is CSS and
// stops when the reader prefers reduced motion.

import type { Mood } from "../observe/feed.ts";

export function mugSvg(mood: Mood): string {
  const limb = (d: string, w = 20) => `<path d="${d}" class="lo" stroke-width="${w + 9}"/><path d="${d}" class="li" stroke-width="${w}"/>`;
  const hand = (x: number, y: number, r = 16) => `<circle cx="${x}" cy="${y}" r="${r}" class="hand"/>`;
  const eye = (x: number, y = 214) => `<g class="eye"><ellipse cx="${x}" cy="${y}" rx="20" ry="24" fill="#fff"/><g class="pupil"><circle cx="${x}" cy="${y}" r="9.5" fill="#0d0b0b"/><circle cx="${x + 3.5}" cy="${y - 4}" r="3" fill="#fff"/></g></g>`;
  return `<svg class="mug" data-mood="${mood}" viewBox="-40 -10 460 410" role="img" aria-label="ORACLE mug mascot">
<defs>
 <linearGradient id="mb" x1="0" x2="1"><stop offset="0" stop-color="#3a3331"/><stop offset=".18" stop-color="#1d1918"/><stop offset=".75" stop-color="#0f0d0d"/><stop offset="1" stop-color="#241f1e"/></linearGradient>
 <linearGradient id="cf" y2="1" x2="0"><stop offset="0" stop-color="#c77a3a"/><stop offset="1" stop-color="#5c2f14"/></linearGradient>
</defs>
<ellipse class="shadow" cx="165" cy="374" rx="130" ry="13" fill="#000" opacity=".5"/>
<g class="bob">
 <g class="feet"><path class="foot" d="M92 372C84 352 104 340 124 340L138 340L138 372Z"/><path class="foot" d="M238 372C246 352 226 340 206 340L192 340L192 372Z"/></g>
 <g class="tilt">
  <g class="handle">${limb("M268 190C322 172 342 208 334 244C326 280 296 292 258 284", 24)}</g>
  <g class="pose p-happy back">${limb("M62 235C20 215 4 180 2 140")}${hand(1, 132)}${limb("M268 235C318 215 346 180 350 136")}${hand(351, 128)}</g>
  <g class="pose p-test back">${limb("M62 240C26 256 16 286 44 300")}</g>
  <path d="M55 150C55 232 62 290 84 318C98 336 130 342 165 342C200 342 232 336 246 318C268 290 275 232 275 150Z" fill="url(#mb)" class="body" />
  <path d="M72 178C73 236 80 284 98 310" class="shine"/>
  <ellipse cx="165" cy="150" rx="110" ry="27" fill="#171313" stroke="#f6ede0" stroke-width="8"/>
  <ellipse cx="165" cy="157" rx="93" ry="16" fill="url(#cf)"/><ellipse cx="150" cy="154" rx="52" ry="6" fill="#e09a58" opacity=".45"/>
  <g class="flame"><g class="f1">
   <path d="M160 170C158 140 108 135 106 102C105 72 160 66 171 33C196 62 188 78 184 90C192 82 200 72 207 59C210 78 214 84 222 90C246 108 242 140 215 148C190 156 172 160 160 170Z" fill="#fff8ee" stroke="#0b0909" stroke-width="5" stroke-linejoin="round"/>
   <path d="M160 168C158 140 110 134 108.500 102C108 80 142 70 160 53C160 80 138 92 144 112C150 132 170 140 160 168Z" fill="#f5222d"/>
  </g><path class="f2" d="M206 62C188 84 180 96 186 114C190 126 184 140 172 156C204 142 214 120 206 100C202 86 206 76 206 62Z" fill="#f5222d"/></g>
  <g class="code" fill="none" stroke="#f6ede0" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"><path d="M141 266L122 281L141 296M189 266L208 281L189 296"/><path class="slash" d="M173 258L157 304"/></g>
  <g class="eyes">${eye(128)}${eye(202)}</g>
  <g class="brows" fill="none" stroke="#f6ede0" stroke-width="6" stroke-linecap="round"><path class="bl" d="M108 184L146 186"/><path class="br" d="M184 186L222 184"/></g>
  <g class="pose p-happy" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"><path d="M108 220Q128 194 148 220M182 220Q202 194 222 220"/></g>
  <g class="pose p-sleep" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"><path d="M108 214Q128 230 148 214M182 214Q202 230 222 214"/></g>
  <g class="pose p-test"><path d="M92 192H238V200C238 236 228 246 206 246C184 246 176 232 172 208H158C154 232 146 246 124 246C102 246 92 236 92 200Z" fill="#060505" stroke="#f6ede0" stroke-width="4"/><path d="M112 202L104 226M126 202L114 236M196 202L188 226M210 202L198 236" stroke="#fff" stroke-width="5" opacity=".55" stroke-linecap="round"/></g>
 </g>
 <g class="pose p-scan">${limb("M262 262C292 282 318 276 326 250")}<g class="lens"><path d="M330 258L340 224" stroke="#a8622d" stroke-width="13" stroke-linecap="round"/><circle cx="350" cy="184" r="37" fill="#cfe3ea" fill-opacity=".16" stroke="#f6ede0" stroke-width="9"/><path d="M328 176Q334 158 352 156" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/></g>${hand(328, 258)}${limb("M66 246C36 262 34 292 66 298")}</g>
 <g class="pose p-think">${limb("M262 262C300 300 262 330 226 312")}${hand(220, 310, 17)}${limb("M66 246C36 262 34 292 66 298")}</g>
 <g class="pose p-code"><g class="hl">${limb("M66 262C34 280 34 316 78 326")}</g><g class="hr">${limb("M264 262C300 282 296 318 256 326")}</g>
  <path d="M84 256H252Q262 256 261 266L254 354H82L75 266Q74 256 84 256Z" fill="#211c1b" stroke="#f6ede0" stroke-width="5" stroke-linejoin="round"/><rect x="56" y="352" width="224" height="15" rx="7" fill="#3a3331" stroke="#f6ede0" stroke-width="4"/><g fill="none" stroke="#f5222d" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M147 292L133 305L147 318M189 292L203 305L189 318M173 288L163 322"/></g></g>
 <g class="pose p-test">${limb("M262 256C290 270 304 280 306 292")}<g class="clip"><rect x="282" y="212" width="92" height="116" rx="8" fill="#f6ede0" stroke="#0b0909" stroke-width="4"/><rect x="310" y="203" width="36" height="17" rx="5" fill="#a8622d"/><g fill="none" stroke="#1d8f4e" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path class="tk" pathLength="1" d="M295 246l7 7l12 -14"/><path class="tk" pathLength="1" d="M295 273l7 7l12 -14"/><path class="tk" pathLength="1" d="M295 300l7 7l12 -14"/></g><path d="M326 247H360M326 274H352M326 301H358" stroke="#8d8076" stroke-width="5" stroke-linecap="round"/></g>${hand(284, 318, 14)}</g>
 <g class="pose p-oops">${limb("M66 240C24 230 20 180 62 168", 18)}${hand(64, 168, 14)}${limb("M264 240C308 230 312 180 268 168", 18)}${hand(266, 168, 14)}</g>
</g>
<g class="pose p-think"><text class="q" x="306" y="110">?</text></g>
<g class="pose p-oops"><text class="q" x="296" y="112">!</text></g>
<g class="pose p-sleep zz"><text x="262" y="112" font-size="34">z</text><text x="290" y="82" font-size="44">z</text><text x="324" y="44" font-size="56">z</text></g>
<g class="pose p-happy conf">${([[20,60,"#f5222d"],[70,20,"#f6ede0"],[110,60,"#c77a3a"],[250,30,"#f5222d"],[300,70,"#f6ede0"],[340,30,"#c77a3a"],[40,0,"#c77a3a"],[280,-4,"#f6ede0"],[380,80,"#f5222d"],[-14,90,"#f6ede0"]] as [number, number, string][]).map(([x, y, c], i) => `<rect x="${x}" y="${y}" width="10" height="16" rx="2" fill="${c}" style="--i:${i}"/>`).join("")}</g>
</svg>`;
}

export const MUG_CSS = `.mug{display:block;width:100%;height:auto;overflow:visible}
.mug .lo,.mug .li{fill:none;stroke-linecap:round;stroke-linejoin:round}.mug .lo{stroke:#f6ede0}.mug .li{stroke:#191514}
.mug .hand,.mug .foot{fill:#191514;stroke:#f6ede0;stroke-width:4.5}.mug .body{stroke:#f6ede0;stroke-width:5}
.mug .shine{fill:none;stroke:#7d706a;stroke-width:7;stroke-linecap:round;opacity:.55}
.mug .q{font:900 84px Montserrat,system-ui;fill:#f5222d}.mug .zz text{font-family:Montserrat,system-ui;font-weight:800;fill:#f6ede0}
.mug .pose{opacity:0;transition:opacity 180ms ease}
${["scan", "think", "code", "test", "happy", "oops", "sleep"].map((m) => `.mug[data-mood=${m}] .p-${m}`).join(",")}{opacity:1}
.mug[data-mood=happy] .eyes,.mug[data-mood=sleep] .eyes,.mug[data-mood=test] .eyes,.mug[data-mood=happy] .brows,.mug[data-mood=sleep] .brows,.mug[data-mood=test] .brows{opacity:0}
.mug[data-mood=sleep] .feet,.mug[data-mood=code] .feet,.mug[data-mood=code] .code{opacity:0}
.mug .tilt,.mug .bob,.mug .flame,.mug .f1,.mug .f2,.mug .eye,.mug .bl,.mug .br,.mug .lens,.mug .hl,.mug .hr{transform-box:view-box}
.mug .tilt{transform-origin:165px 340px;transition:transform 400ms cubic-bezier(.23,1,.32,1)}
.mug[data-mood=think] .tilt{transform:rotate(-5deg)}.mug[data-mood=sleep] .tilt{transform:translateY(26px) rotate(-9deg) scaleY(.94)}.mug[data-mood=scan] .tilt{transform:rotate(3deg)}
.mug .pupil{transition:transform 300ms cubic-bezier(.77,0,.175,1)}
.mug[data-mood=scan] .pupil{transform:translate(8px,-3px)}.mug[data-mood=think] .pupil{transform:translate(6px,-11px)}.mug[data-mood=code] .pupil{transform:translate(0,10px)}.mug[data-mood=oops] .pupil{transform:scale(1)}
.mug .bl,.mug .br{transition:transform 300ms ease}.mug .bl{transform-origin:127px 185px}.mug .br{transform-origin:203px 185px}
.mug[data-mood=code] .bl{transform:translateY(6px) rotate(14deg)}.mug[data-mood=code] .br{transform:translateY(6px) rotate(-14deg)}
.mug[data-mood=think] .br{transform:translateY(-7px) rotate(-8deg)}.mug[data-mood=oops] .bl{transform:translateY(-2px) rotate(-18deg)}.mug[data-mood=oops] .br{transform:translateY(-2px) rotate(18deg)}
@media (prefers-reduced-motion:no-preference){
.mug .f1{transform-origin:165px 168px;animation:sway 2.6s ease-in-out infinite alternate}.mug .f2{transform-origin:180px 156px;animation:sway 1.7s ease-in-out infinite alternate-reverse}
.mug[data-mood=sleep] .flame{transform-origin:165px 166px;transform:scaleY(.6)}
.mug .eye{transform-origin:165px 214px;animation:blink 4.6s infinite}
.mug .bob{transform-origin:165px 372px;animation:breathe 3.2s ease-in-out infinite alternate}
.mug[data-mood=happy] .bob{animation:hop 640ms cubic-bezier(.33,0,.4,1) infinite alternate}.mug[data-mood=oops] .bob{animation:shake 420ms ease-in-out 3}
.mug[data-mood=code] .hl{animation:tap 230ms ease-in-out infinite alternate}.mug[data-mood=code] .hr{animation:tap 230ms ease-in-out infinite alternate-reverse}
.mug[data-mood=scan] .lens{animation:look 2.4s ease-in-out infinite alternate}
.mug .tk{stroke-dasharray:1;animation:tick 3.6s infinite}.mug .tk:nth-child(2){animation-delay:.5s}.mug .tk:nth-child(3){animation-delay:1s}
.mug .zz text{animation:zz 3s ease-out infinite}.mug .zz text:nth-child(2){animation-delay:.5s}.mug .zz text:nth-child(3){animation-delay:1s}
.mug[data-mood=happy] .conf rect{transform-box:fill-box;transform-origin:center;animation:fall 2s linear infinite;animation-delay:calc(var(--i)*-.37s)}}
@keyframes sway{from{transform:skewX(-5deg) scaleY(.96)}to{transform:skewX(6deg) scaleY(1.07)}}
@keyframes blink{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.08)}}
@keyframes breathe{from{transform:scale(1)}to{transform:scale(1.012,.985)}}
@keyframes hop{from{transform:scale(1.04,.95)}to{transform:translateY(-22px)}}
@keyframes shake{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}
@keyframes tap{from{transform:translateY(0)}to{transform:translateY(-7px)}}
@keyframes look{from{transform:translate(-8px,6px)}to{transform:translate(8px,-6px)}}
@keyframes tick{0%{stroke-dashoffset:1}12%,90%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes zz{0%{opacity:0;transform:translateY(12px)}30%{opacity:1}100%{opacity:0;transform:translateY(-16px)}}
@keyframes fall{0%{transform:translateY(-20px);opacity:0}15%{opacity:1}100%{transform:translateY(190px) rotate(300deg);opacity:0}}`;
