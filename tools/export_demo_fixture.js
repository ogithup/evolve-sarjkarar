// Usage: node tools/export_demo_fixture.js [district] [windowIndex] [cellM] > api/tests/fixtures/<name>.json
// Opens reference/demo-v10.html in headless Chromium and dumps the demo's own computed state
// (grid, criteria, score, plan) so the Python core can be tested against it (PDF section 9.2).
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const [district = 'Çankaya', win = '0', cell = '100'] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  await p.goto('file://' + path.resolve(__dirname, '..', 'reference', 'demo-v10.html'));
  await p.waitForTimeout(1500);
  const o = await p.evaluate(([district, win, cell]) => {
    const di = ANK.names.indexOf(district), w = ANK.dist[di].win[+win];
    if (AREA.di !== di || Math.abs(AREA.lonC - w.lon) > 1e-9 || Math.abs(AREA.latC - w.lat) > 1e-9) setArea(di, w.lon, w.lat, false);
    if (S.cellM !== +cell) { S.cellM = +cell; }
    rebuild();
    const A = Array.from;
    return {
      area: AREA.name, district_index: di, window_index: +win, center: [AREA.lonC, AREA.latC], cell_m: S.cellM,
      nx: G.nx, ny: G.ny, n: G.n, nIn: G.nIn, nEl: G.nEl, people: G.people, gmax: G.gmax,
      inside: A(G.inside), mask: A(G.mask), el: A(G.el), mah: A(G.mah), conf: A(G.conf),
      crit: G.crit.map(a => A(a)), demand: A(G.demand), pop: A(G.pop), gain0: A(G.gain0),
      stations: G.st.map(s => [s[0], s[1], s[2] || 0]),
      pairs: S.pairs, weights: S.w, cr: groupRes().cr, expert_cr: S.pairs.map(p => ahp(matOf(p)).cr),
      expert_w: S.pairs.map(p => ahp(matOf(p)).w), kendall_w: kendallW(),
      score: A(SC),
      plan: { k: S.k, dmin: S.dmin, alpha: S.alpha, picks: PLAN.picks, coverage: PLAN.coverage, mean: PLAN.mean },
      simple: { picks: SIMPLE.picks, coverage: SIMPLE.coverage }, top5: TOP5.picks,
      topsis: A(topsis(G, S.w)),
      rng42: (() => { const r = mulberry(42); return [r(), r(), r(), r(), r()]; })(),
      gauss7: (() => { const g = gaussOf(mulberry(7)); return [g(), g(), g()]; })(),
    };
  }, [district, win, cell]);
  process.stdout.write(JSON.stringify(o));
  await b.close();
})();
