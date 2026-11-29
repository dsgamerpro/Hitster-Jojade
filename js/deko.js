// Wimpelkette: rot-weiße Wimpel an einer durchhängenden Schnur, die sich leicht im Wind bewegen.
// Wird in jedes Element mit der Klasse .bunting gezeichnet und bei Größenänderung neu gebaut.

const NS = 'http://www.w3.org/2000/svg';
const H = 36;          // Höhe der Kette
const GAP = 26;        // Abstand der Wimpel
const PW = 19;         // Wimpelbreite
const PH = 22;         // Wimpelhöhe
const SPAN = 210;      // Abstand der Aufhängepunkte

function el(name, attrs) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function build(box) {
  const w = Math.max(320, Math.round(box.clientWidth || window.innerWidth));
  const spans = Math.max(1, Math.round(w / SPAN));
  const span = w / spans;
  // Schnur hängt zwischen den Aufhängepunkten durch
  const y = (x) => 2 + 6 * Math.sin(Math.PI * ((x % span) / span));

  const svg = el('svg', { viewBox: `0 0 ${w} ${H}`, width: '100%', height: H, 'aria-hidden': 'true', focusable: 'false' });
  const garland = el('g', { class: 'garland' });
  let d = '';
  for (let x = 0; x <= w; x += 4) d += (x ? ' L' : 'M') + x + ' ' + y(x).toFixed(2);
  garland.append(el('path', { d, class: 'string' }));

  const n = Math.ceil(w / GAP);
  for (let i = 0; i < n; i++) {
    const cx = i * GAP + GAP / 2;
    const top = y(cx);
    const red = i % 2 === 0;
    const tri = el('path', {
      d: `M${(cx - PW / 2).toFixed(1)} ${top.toFixed(1)} L${(cx + PW / 2).toFixed(1)} ${top.toFixed(1)} L${cx.toFixed(1)} ${(top + PH).toFixed(1)} Z`,
      class: 'pennant ' + (red ? 'red' : 'white'),
    });
    // Versetzte Startzeit: Die Bewegung läuft wie eine Welle durch die Kette
    tri.style.animationDelay = `${(-i * 0.21).toFixed(2)}s`;
    tri.style.animationDuration = `${(2.6 + (i % 3) * 0.35).toFixed(2)}s`;
    garland.append(tri);
  }
  svg.append(garland);
  box.replaceChildren(svg);
}

function init() {
  const boxes = document.querySelectorAll('.bunting');
  boxes.forEach(build);
  let lastW = window.innerWidth;
  let t = 0;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (Math.abs(window.innerWidth - lastW) < 8) return;
      lastW = window.innerWidth;
      boxes.forEach(build);
    }, 150);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
