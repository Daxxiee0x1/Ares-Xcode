import { useState } from "react";

const starter = {
  "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport"
    content="width=device-width, initial-scale=1" />
  <title>Orbit | Beyond Earth</title>
  <link rel="stylesheet" href="src/style.css" />
</head>
<body>
  <header class="navbar">
    <a href="./" class="logo">Orbit</a>
    <button class="menu" aria-label="Menu"></button>
  </header>

  <main class="hero">
    <h1>Beyond Earth</h1>
    <p>Discover the wonders of the universe.</p>
    <button class="explore">
      Start exploring <span>↗</span>
    </button>
  </main>

  <footer class="controls">
    <output>01</output>
    <progress value="1" max="3"></progress> 03
    <button aria-label="Previous">←</button>
    <button aria-label="Next">→</button>
  </footer>

  <script src="src/script.js"></script>
</body>
</html>
`,
  "src/style.css": `* { box-sizing: border-box; }
body {
  margin: 0;
  background: #090720;
  color: white;
  height: 100dvh;
  overflow: hidden;
  font-family: Arial, sans-serif;
}
body::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: url('../public/orbit.webp') center / 100% 100%;
  filter: hue-rotate(var(--hue, 0deg));
  transition: filter .5s;
}
.navbar, .controls {
  position: absolute;
  left: 6%;
  right: 6%;
  display: flex;
  align-items: center;
}
.navbar { top: 5%; justify-content: space-between; }
.logo {
  display: flex;
  align-items: center;
  gap: 11px;
  color: inherit;
  font-weight: 600;
  font-size: clamp(18px, 4.5vw, 24px);
  letter-spacing: -.04em;
  text-decoration: none;
}
.logo::before {
  content: '';
  width: 1em;
  aspect-ratio: 1;
  border-radius: 50%;
  background: linear-gradient(transparent 43%, #18132e 44% 55%, transparent 56%),white;
  transform: rotate(-32deg);
  outline: 1px solid white;
  outline-offset: 2px;
}
button {
  font: inherit;
  cursor: pointer;
  background: none;
  color: inherit;
  border: none;
}
.menu {
  width: 23px;
  height: 10px;
  border-block: 2px solid;
}
nav {
  position: absolute;
  right: 0;
  top: 34px;
  background: #100e25;
  border: 1px solid #ffffff50;
  padding: 10px;
  border-radius: 8px;
  z-index: 1;
}
nav button { display: block; padding: 8px; }
.hero {
  position: absolute;
  top: 44%;
  width: 100%;
  text-align: center;
  text-shadow: 0 2px 14px #130a35;
}
h1 {
  font-size: min(11.2vw, 10.8vh);
  letter-spacing: -.061em;
  margin: 0;
  line-height: 1.06;
}
p {
  margin: 2.1vh 0 4vh;
  font-size: clamp(12px, 3.2vw, 18px);
  text-shadow: 0 1px 5px #0b0426;
}
.explore {
  background: white;
  color: #15122b;
  font-weight: 600;
  font-size: clamp(12px, 2.8vw, 16px);
  padding: .9em 1.55em;
  border-radius: 30px;
}
.explore span { margin-left: 6px; font-size: 1.15em; }
button:hover { opacity: .78; }
.controls {
  bottom: 5%;
  gap: 10px;
  font-size: 12px;
  color: #c4bfd2;
}
output { color: white; }
progress { height: 3px; width: 18%; accent-color: white; }
.controls button {
  width: clamp(32px, 8vw, 44px);
  aspect-ratio: 1;
  color: white;
  border: 1px solid #ffffff80;
  border-radius: 50%;
  font-size: 19px;
}
.controls button:first-of-type { margin-left: auto; }
@media(min-aspect-ratio: 6/5) {
  body::before { background-size: cover; background-position: center 36%; }
}
`,
  "src/script.js": `const slides = [
  ['Beyond Earth', 'Discover the wonders of the universe.'],
  ['Blue Horizon', 'Trace the light of a distant star.'],
  ['Solar Drift', 'Watch the last rays of a setting sun.']
];
let index = 0;
const find = selector => document.querySelector(selector);
function show(n) {
  index = (n + slides.length) % slides.length;
  find('h1').textContent = slides[index][0];
  find('p').textContent = slides[index][1];
  find('output').value = '0' + (index + 1);
  find('progress').value = index + 1;
  document.body.style.setProperty('--hue', [0,-50,120][index] + 'deg');
  find('nav')?.remove();
}
find('.logo').onclick = e => { e.preventDefault(); show(0); };
find('.explore').onclick = () => show(index + 1);
find('[aria-label="Next"]').onclick = () => show(index + 1);
find('[aria-label="Previous"]').onclick = () => show(index - 1);
find('.menu').onclick = () => {
  if (find('nav')) return find('nav').remove();
  const menu = document.createElement('nav');
  slides.forEach(([title], i) => {
    const item = document.createElement('button');
    item.textContent = title;
    item.onclick = () => show(i);
    menu.append(item);
  });
  find('header').append(menu);
};
`,
  "public/orbit.webp": "/orbit.webp",
  ".gitignore": "node_modules/\ndist/\n.env\n",
  "package.json": JSON.stringify(
    {
      name: "orbit-landing",
      version: "1.0.0",
      private: true,
      scripts: { dev: "vite", build: "vite build" },
      devDependencies: { vite: "^8.4.0" },
    },
    null,
    2,
  ),
  "README.md":
    "# Orbit\n\nA miniature journey through space.\n\nOpen index.html or install dependencies with npm install and run npm run dev.\n",
};

const web = (title, body, css, js) => ({
  "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  ${body}
  <script src="script.js"></script>
</body>
</html>\n`,
  "style.css": `body {\n  margin: 0;\n  display: grid;\n  min-height: 100vh;\n  place-content: center;\n  font-family: system-ui, sans-serif;\n  text-align: center;\n  background: #141328;\n  color: white;\n}\nbutton { padding: 10px 22px; border: none; border-radius: 8px; cursor: pointer; }\n${css}\n`,
  "script.js": js + "\n",
});
const focus = web(
  "Focus",
  "<h1>Focus</h1>\n  <time>25:00</time>\n  <button>Start</button>",
  `body { background: radial-gradient(ellipse at bottom, #83529d, #241d4a 75%); }
h1 { text-transform: uppercase; font-size: 14px; letter-spacing: 5px; }
time { font: 64px monospace; margin: 20px; }
button { background: lavender; color: #30214e; }`,
  `const button = document.querySelector('button');
let seconds = 1500;
let timer;
button.onclick = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
    button.textContent = 'Start';
    return;
  }
  if (!seconds) seconds = 1500;
  button.textContent = 'Pause';
  timer = setInterval(() => {
    seconds--;
    document.querySelector('time').textContent = [Math.floor(seconds/60), seconds%60].map(n => String(n).padStart(2, '0')).join(':');
    if (!seconds) button.click();
  }, 1000);
};`,
);
const palette = web(
  "Palette Studio",
  "<h1>Palette Studio</h1>\n  <main></main>\n  <button>Shuffle</button>",
  `body {background:#f6ede2;color:#302744}
main {display:flex; overflow:hidden; border-radius:14px; margin:20px 0;}
main div {padding:60px 1vw; font: 3vw monospace;}
button {background:#302744;color:white}`,
  `const colors = ['#ebb6cb', '#f18b68', '#ffce78', '#a6d7be', '#8eaee8'];
function show() {
  document.querySelector('main').replaceChildren(...colors.map(c => {
    const item = document.createElement('div');
    item.style.background = c;
    item.textContent = c;
    return item;
  }));
}
document.querySelector('button').onclick = () => {
  for (let i=0; i<colors.length; i++) colors[i] = '#' + Array.from({length:3}, () => Math.floor(128 + Math.random()*128).toString(16)).join('');
  show();
};
show();`,
);
export const examples = { orbit: starter, focus, palette };
export const defaultProjects = [
  { id: "orbit", name: "orbit-landing", type: "HTML" },
  { id: "focus", name: "focus-timer", type: "JavaScript" },
  { id: "palette", name: "palette-studio", type: "JavaScript" },
];

// Only the bundled sample can render in the host. Any edit switches to the sandbox.
export function isStarter(files, entry) {
  return (
    entry === "index.html" &&
    ["index.html", "src/style.css", "src/script.js", "public/orbit.webp"].every(
      (path) => files[path] === starter[path],
    )
  );
}
const slides = [
  ["Beyond Earth", "Discover the wonders of the universe.", 0],
  ["Blue Horizon", "Trace the light of a distant star.", -50],
  ["Solar Drift", "Watch the last rays of a setting sun.", 120],
];
export function StarterPreview({ phone }) {
  const [index, set] = useState(0),
    [menu, toggle] = useState(false);
  function show(i) {
    set((i + slides.length) % slides.length);
    toggle(false);
  }
  return (
    <div
      className={"sample " + (phone ? "phone" : "")}
      style={{ "--tone": slides[index][2] + "deg" }}
    >
      <header>
        <button className="orbit-logo" onClick={() => show(0)}>
          Orbit
        </button>
        <button
          className="orbit-menu"
          aria-label="Menu"
          aria-expanded={menu}
          onClick={() => toggle(!menu)}
        />
      </header>
      {menu && (
        <section>
          {slides.map(([title], i) => (
            <button key={title} onClick={() => show(i)}>
              {title}
            </button>
          ))}
        </section>
      )}
      <div className="hero">
        <h1>{slides[index][0]}</h1>
        <p>{slides[index][1]}</p>
        <button onClick={() => show(index + 1)}>
          Start exploring <span>↗</span>
        </button>
      </div>
      <footer>
        <output>0{index + 1}</output>
        <div>
          <i style={{ width: `${((index + 1) * 100) / 3}%` }} />
        </div>
        03
        <button aria-label="Previous" onClick={() => show(index - 1)}>
          ←
        </button>
        <button aria-label="Next" onClick={() => show(index + 1)}>
          →
        </button>
      </footer>
    </div>
  );
}
