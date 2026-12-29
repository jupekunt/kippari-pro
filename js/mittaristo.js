// Mittarit-välilehti: trimmi, kallistus, pystyliike ja runkoiskut puhelimen antureista sekä simuloitu kuva iskusta veneen pohjaan.
// Mitattua: kulmat (asentoanturi), pystykiihtyvyys ja iskut (kiihtyvyysanturi), nopeus (GPS).
// Simuloitua: sivukuvan aallot ja pohjan painekuva – iskun voimakkuus on mitattu, mutta sen paikka ja jakauma pohjassa tulevat mallista (ydin.js: iskuKohta, pohjaPaine).
'use strict';
const mit = {
  paalla: false, demo: false, demoAjastin: 0, demoT0: 0, demoIsku: null,
  g: null, t: 0, aika: 0, av: 0, avJ: 0, trim: null, heel: null, heave: 0,
  isk: new Iskumittari(), py: new Pystyliike(), hist: [], histT: 0, pulssit: [], viimeIsku: null,
  raf: 0, piirtoT: 0, luvutT: 0, vaihe: 0, ruutu: null, kuva: null
};
const MIT_GW = 96, MIT_GH = 32, MIT_DEMO_KN = 28;
const mitTuore = () => Date.now() - mit.aika < 2000;
// Nopeus solmuina: kokeilussa kiinteä, muuten tuore GPS-nopeus. null = ei tietoa.
function mitKn() {
  if (mit.demo) return MIT_DEMO_KN;
  const f = gps.viime; return f && f.sog != null && Date.now() - f.t < 10000 ? f.sog / SOLMU : null;
}

// ---------- anturit ----------
function mitLiike(ev) {
  if (mit.demo) return;
  const a = ev.accelerationIncludingGravity; if (!a || a.x == null) return;
  const t = Date.now(), dt = mit.t ? Math.max(0.001, Math.min(0.1, (t - mit.t) / 1000)) : 0.016; mit.t = t;
  const v = [a.x, a.y, a.z];
  if (!mit.g) mit.g = v.slice(); else { const k = Math.min(1, dt); for (let i = 0; i < 3; i++) mit.g[i] += k * (v[i] - mit.g[i]); }      // painovoiman suunta: noin sekunnin keskiarvo
  const kulmat = kall.heel != null && Date.now() - kall.aika < 5000;
  mitSyota(t, dt, pystyKiihtyvyys(v, mit.g), kulmat ? kall.trim : null, kulmat ? kall.heel : null);
}
// Yksi näyte mittaristoon: av = pystykiihtyvyys (g), trimmi ja kallistus asteina tai null.
function mitSyota(t, dt, av, trimmi, kallistus) {
  mit.aika = t; mit.av = av; mit.heave = mit.py.syota(dt, av); mit.trim = trimmi; mit.heel = kallistus;
  // käyriin 20 näytettä sekunnissa; kiihtyvyydestä jakson suurin poikkeama, jotta lyhytkin isku näkyy
  if (Math.abs(av) > Math.abs(mit.avJ)) mit.avJ = av;
  if (t - mit.histT >= 50) { mit.histT = t; mit.hist.push([t, trimmi, mit.heave, mit.avJ]); mit.avJ = 0; while (mit.hist.length && t - mit.hist[0][0] > 12500) mit.hist.shift(); }
  const isku = mit.isk.syota(t, av);
  if (isku) {
    mit.viimeIsku = isku;
    mit.pulssit.push({ t: isku.t, g: isku.g, x: iskuKohta(mitKn(), trimmi), i: Math.max(0.3, Math.min(1, isku.g / 2)), siemen: Math.random() * 1000 });
    if (mit.pulssit.length > 8) mit.pulssit.shift();
    if (!mit.demo && tal && tal.tila === 'matka') {      // matkan suurin isku ja yli 0,5 g:n iskujen määrä talteen lokiin
      if (isku.g > (tal.m.iskuMax || 0)) tal.m.iskuMax = isku.g;
      if (isku.g >= 0.5) tal.m.iskuN = (tal.m.iskuN || 0) + 1;
    }
  }
}
// Anturit käyntiin. iPhone ja iPad kysyvät luvan liikeantureihin, ja pyyntö kelpaa vain napautuksesta: molemmat luvat pyydetään heti, ennen ensimmäistäkään odotusta.
async function mitPaalle(hiljaa) {
  if (mit.paalla) return true;
  const sano = t => { if (!hiljaa) ilmoita(t); };
  try {
    if (typeof DeviceMotionEvent === 'undefined') { sano('Tässä laitteessa ei ole kiihtyvyysanturia.'); return false; }
    const l1 = DeviceMotionEvent.requestPermission ? DeviceMotionEvent.requestPermission() : 'granted';
    const l2 = typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission ? DeviceOrientationEvent.requestPermission() : 'granted';
    if (await l1 !== 'granted') { sano('Lupaa liikeantureihin ei annettu.'); return false; }
    window.removeEventListener('devicemotion', mitLiike); window.addEventListener('devicemotion', mitLiike); mit.paalla = true;
    let asento = false; try { asento = await l2 === 'granted'; } catch (x) { }
    if (asento && typeof DeviceOrientationEvent !== 'undefined' && !kall.paalla) { window.removeEventListener('deviceorientation', kallKuuntele); window.addEventListener('deviceorientation', kallKuuntele); kall.paalla = true; }
    return true;
  } catch (x) { sano('Liikeantureita ei saatu käyttöön.'); return false; }
}
function mitPois() {
  window.removeEventListener('devicemotion', mitLiike); mit.paalla = false; mit.g = null; mit.t = 0;
  if (!T.as.kallistus) kallPois();
}
// Iskujen mittaus koko matkan ajan (asetus): käyntiin sovelluksen avautuessa, iPhonessa ensimmäisestä napautuksesta.
function mitAutomaatti() {
  if (typeof DeviceMotionEvent === 'undefined') return;
  if (!DeviceMotionEvent.requestPermission) { mitPaalle(true); return; }
  let yrityksia = 0;
  const lopeta = () => { document.removeEventListener('click', yrita, true); document.removeEventListener('touchend', yrita, true); };
  const yrita = async () => {
    if (mit.paalla || !T.as.iskut) { lopeta(); return; }
    if (mit.pyytaa) return; mit.pyytaa = true;
    const ok = await mitPaalle(true); mit.pyytaa = false;
    if (ok || ++yrityksia >= 4) lopeta();
  };
  document.addEventListener('click', yrita, true); document.addEventListener('touchend', yrita, true);
}

// ---------- kokeilu ilman venettä: keksittyä dataa samaan mittaristoon ----------
function mitDemoAskel() {
  const t = Date.now(), s = (t - mit.demoT0) / 1000, JAKSO = 1.3, k = Math.floor(s / JAKSO), vaihe = s / JAKSO - k;
  let av = -0.2 * Math.sin(2 * Math.PI * vaihe);
  // jokaisen aallon pohjalla lyhyt isku (70 ms), voimakkuus vaihtelee
  if (!mit.demoIsku || mit.demoIsku.k !== k) mit.demoIsku = { k, g: 0.35 + 1.6 * Math.pow(Math.random(), 1.6) };
  const d = (vaihe - 0.72) * JAKSO; if (d >= 0 && d < 0.07) av += mit.demoIsku.g * Math.sin(Math.PI * d / 0.07);
  av -= mit.demoIsku.g * 0.07 * 2 / Math.PI / JAKSO;      // iskua edeltää putoaminen: jakson keskiarvo on nolla, kuten oikeassa liikkeessä
  mitSyota(t, 0.02, av, 4.5 + 1.8 * Math.sin(2 * Math.PI * vaihe + 1), 2.5 * Math.sin(2 * Math.PI * s / 5.3));
}
function mitDemo(paalle) {
  clearInterval(mit.demoAjastin); mit.demoAjastin = 0; mit.demo = !!paalle;
  mitTyhjenna();
  if (paalle) { mit.demoT0 = Date.now(); mit.demoAjastin = setInterval(mitDemoAskel, 20); }
}
function mitTyhjenna() { mit.isk.nollaa(); mit.py = new Pystyliike(); mit.hist = []; mit.pulssit = []; mit.viimeIsku = null; mit.avJ = 0; mit.heave = 0; mit.aika = 0; mit.trim = mit.heel = null; }

// ---------- näkymä ----------
function nMittarit() {
  const l = (id, nimi) => '<div class="luku"><b id="' + id + '">–</b><span>' + nimi + '</span></div>';
  return '<div id="mitSivu">' +
    '<div class="kortti"><h2>Mittaristo <span class="mtila" id="mTila"></span></h2>' +
    '<canvas id="mitSivuK" class="mcv" style="height:150px"></canvas>' +
    '<div class="luvut mluvut">' + l('mNop', 'nopeus, ' + NY()) + l('mTrim', 'trimmi, keula ylös +') + l('mKall', '<span id="mKallS">kallistus</span>') + l('mHeave', 'pystyliike, arvio') + '</div></div>' +
    '<div class="kortti"><h2>Iskumittari</h2>' +
    '<div class="misku"><b id="mIsku">–</b><div><span class="mluokka" id="mLuokka"></span><span class="pieni" id="mIskuS">ei iskuja vielä</span></div></div>' +
    '<div class="luvut mluvut">' + l('mMax', 'suurin isku') + l('mN', 'iskuja') + l('mMin', 'iskuja / min') + l('mAv', 'pystykiihtyvyys nyt') + '</div>' +
    '<h3 class="mots">Isku veneen pohjaan – simuloitu</h3>' +
    '<canvas id="mitPohjaK" class="mcv" style="height:240px"></canvas>' +
    '<p class="pieni">Iskun voimakkuus (g) on mitattu puhelimen kiihtyvyysanturilla. Iskun paikka ja painekuva pohjassa ovat laskennallinen malli nopeudesta, trimmistä ja kallistuksesta – eivät mittaus pohjasta.</p></div>' +
    '<div class="kortti"><h2>Viimeiset 12 sekuntia</h2><canvas id="mitKayraK" class="mcv" style="height:236px"></canvas></div>' +
    '<div class="kortti"><div class="napit"><button class="nappi" data-a="mitNolla">Nollaa kulmat (vene suorassa)</button><button class="nappi" data-a="mitNollaaIskut">Nollaa iskut</button>' +
    '<button class="nappi' + (mit.demo ? ' paa' : '') + '" data-a="mitDemo" id="mDemo">' + (mit.demo ? 'Lopeta kokeilu' : 'Kokeile ilman venettä') + '</button></div>' +
    '<label class="kytkin"><span>Mittaa iskut koko matkan ajan<br><span class="pieni">Myös kun muu välilehti on auki. Matkan suurin isku tallentuu lokiin.</span></span><input type="checkbox" data-c="iskut"' + (T.as.iskut ? ' checked' : '') + '></label>' +
    '<p class="pieni">Kiinnitä puhelin tukevasti telineeseen tai laske se tasaiselle alustalle: kädessä tai taskussa liike näkyy iskuina. Lukemat kertovat liikkeen puhelimen kohdalla – keulassa iskut ovat kovempia kuin perässä. ' +
    'Iskuksi lasketaan yli 0,3 g:n pystykiihtyvyys; luokat: alle 0,5 g kevyt, alle 1 g kohtalainen, alle 2 g kova.</p></div></div>';
}
// Kutsutaan aina, kun näkymä on piirretty (sovellus.js: piirra).
function mitNakyma(auki) {
  cancelAnimationFrame(mit.raf); mit.raf = 0;
  if (!auki) { if (mit.demo) mitDemo(false); if (mit.paalla && !T.as.iskut) mitPois(); return; }
  if (!mit.paalla) mitPaalle(true);
  const kierros = () => { if (!$('#mitSivu')) { mit.raf = 0; return; } mitPiirra(); mit.raf = requestAnimationFrame(kierros); };
  mit.luvutT = 0; kierros();
}
function mitPiirra() {
  const nyt = Date.now();
  mitPiirraSivu(nyt); mitPiirraPohja(nyt); mitPiirraKayrat(nyt);
  if (nyt - mit.luvutT > 200) { mit.luvutT = nyt; mitLuvut(nyt); }
}
const MIT_VARIT = { kevyt: '#4cc27d', kohtalainen: '#f0c93a', kova: '#f0903a', 'erittäin kova': '#ff6655' };
function mitLuvut(nyt) {
  const aseta = (id, t) => { const el = $(id); if (el && el.textContent !== t) el.textContent = t; };
  const tuore = mitTuore(), kn = mitKn(), m = v => (v > 0 ? '+' : '') + n(v, 1);
  aseta('#mTila', mit.demo ? 'KOKEILU – keksittyä dataa' : tuore ? 'anturi päällä' : mit.paalla ? 'anturilta ei tule tietoa' : 'anturit eivät ole käytössä');
  $('#mTila').classList.toggle('demo', mit.demo);
  aseta('#mNop', kn == null ? '–' : n(nopeus(kn * SOLMU), 1));
  aseta('#mTrim', tuore && mit.trim != null ? m(mit.trim) + '°' : '–');
  aseta('#mKall', tuore && mit.heel != null ? n(Math.abs(mit.heel), 0) + '°' : '–');
  aseta('#mKallS', tuore && mit.heel != null && Math.round(mit.heel) ? 'kallistus ' + (mit.heel > 0 ? 'oikealle' : 'vasemmalle') : 'kallistus');
  aseta('#mHeave', tuore ? (Math.round(mit.heave * 100) > 0 ? '+' : '') + n(mit.heave * 100, 0) + ' cm' : '–');
  aseta('#mAv', tuore ? (mit.av > 0 ? '+' : '') + n(mit.av, 2) + ' g' : '–');
  const v = mit.viimeIsku, lk = v ? iskuLuokka(v.g) : '';
  aseta('#mIsku', v ? n(v.g, 1) + ' g' : '–');
  aseta('#mLuokka', lk); $('#mLuokka').style.background = lk ? MIT_VARIT[lk] : 'none';
  aseta('#mIskuS', v ? 'viimeisin isku ' + Math.max(0, Math.round((nyt - v.t) / 1000)) + ' s sitten' : 'ei iskuja vielä');
  aseta('#mMax', mit.isk.n ? n(mit.isk.max, 1) + ' g' : '–');
  aseta('#mN', String(mit.isk.n));
  aseta('#mMin', String(mit.isk.minuutissa(nyt)));
}
// Piirtoalusta näytön tarkkuudella. Palauttaa null, jos alusta ei ole näkyvissä.
function mitAlusta(id) {
  const cv = $(id); if (!cv) return null;
  const d = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return null;
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
  const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H);
  return { c, W, H };
}

// ---------- sivukuva: vene aallokossa, trimmi ja pystyliike mittauksesta, isku nuolena ja roiskeena ----------
function mitPiirraSivu(nyt) {
  const a = mitAlusta('#mitSivuK'); if (!a) return; const { c, W, H } = a;
  const tuore = mitTuore(), kn = mitKn() || 0, trim = tuore && mit.trim != null ? rajaa(mit.trim, -15, 25) : 0, heave = tuore ? rajaa(mit.heave, -0.6, 0.6) : 0;
  const dt = mit.piirtoT ? Math.min(0.1, (nyt - mit.piirtoT) / 1000) : 0; mit.piirtoT = nyt; mit.vaihe += dt * (14 + kn * 7);
  const y0 = H * 0.66, L = Math.min(W * 0.46, 200), amp = 3 + Math.min(5, Math.abs(heave) * 20);
  const aalto = x => y0 + amp * Math.sin((x + mit.vaihe) / 38) + amp * 0.45 * Math.sin((x + mit.vaihe * 1.4) / 17 + 1);
  const meri = (vari, siirto) => { c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 6; x += 6) c.lineTo(x, aalto(x + siirto) + (siirto ? -4 : 0)); c.lineTo(W, H); c.closePath(); c.fillStyle = vari; c.fill(); };
  const tv = c.createLinearGradient(0, 0, 0, H); tv.addColorStop(0, '#0d1d2b'); tv.addColorStop(1, '#16384f'); c.fillStyle = tv; c.fillRect(0, 0, W, H);
  meri('#124a6b', 90);
  // veneen koordinaatisto: x perästä (−L/2) keulaan (+L/2), y alaspäin; keula nousee trimmin verran, vene liikkuu pystyliikkeen mukana
  const vene = () => { c.translate(W * 0.46, y0 - 0.012 * L - heave * L / 7); c.translate(-0.25 * L, 0.04 * L); c.rotate(-trim * RAD); c.translate(0.25 * L, -0.04 * L); };
  c.save(); vene();
  c.fillStyle = '#22303a'; c.fillRect(-0.565 * L, -0.115 * L, 0.065 * L, 0.1 * L); c.fillRect(-0.548 * L, -0.02 * L, 0.026 * L, 0.1 * L);      // perämoottori
  c.beginPath(); c.moveTo(-0.5 * L, -0.06 * L); c.lineTo(0.5 * L, -0.1 * L); c.quadraticCurveTo(0.44 * L, 0, 0.26 * L, 0.04 * L); c.lineTo(-0.5 * L, 0.05 * L); c.closePath(); c.fillStyle = '#e9f0f3'; c.fill();
  c.beginPath(); c.moveTo(-0.5 * L, -0.008 * L); c.lineTo(0.465 * L, -0.048 * L); c.quadraticCurveTo(0.42 * L, 0.008 * L, 0.26 * L, 0.04 * L); c.lineTo(-0.5 * L, 0.05 * L); c.closePath(); c.fillStyle = '#7cc3d4'; c.fill();
  c.beginPath(); c.moveTo(-0.11 * L, -0.066 * L); c.lineTo(-0.08 * L, -0.19 * L); c.lineTo(0.09 * L, -0.19 * L); c.lineTo(0.2 * L, -0.087 * L); c.closePath(); c.fillStyle = '#cfdce3'; c.fill();      // hytti
  c.beginPath(); c.moveTo(-0.075 * L, -0.085 * L); c.lineTo(-0.058 * L, -0.172 * L); c.lineTo(0.078 * L, -0.172 * L); c.lineTo(0.165 * L, -0.09 * L); c.closePath(); c.fillStyle = '#2c4658'; c.fill();      // ikkunat
  c.fillStyle = '#e9f0f3'; c.fillRect(-0.16 * L, -0.207 * L, 0.29 * L, 0.02 * L);
  c.restore();
  // etualan vesi: pohja jää veden alle
  meri('rgba(24,94,134,.78)', 0);
  c.beginPath(); for (let x = 0; x <= W + 6; x += 6) c[x ? 'lineTo' : 'moveTo'](x, aalto(x)); c.strokeStyle = 'rgba(190,225,240,.55)'; c.lineWidth = 1.2; c.stroke();
  // iskut: keltainen nuoli pohjaan, lukema ja roiske
  c.save(); vene();
  for (const q of mit.pulssit) {
    const ika = (nyt - q.t) / 1000; if (ika < 0 || ika > 0.9) continue;
    const bx = (q.x - 0.5) * L, by = 0.046 * L, al = 1 - ika / 0.9, pit = 14 + 30 * q.i;
    c.globalAlpha = al; c.strokeStyle = '#fff'; c.lineWidth = 1.4; c.lineCap = 'round'; c.beginPath();
    for (let k = 0; k < 12; k++) {
      const r = Math.abs(Math.sin(q.siemen + k * 12.9898)), kulma = Math.PI * (0.08 + 0.84 * k / 11), d0 = 4 + ika * 46 * (0.5 + r) * (0.6 + q.i), d1 = d0 + 4 + 9 * r * q.i;
      c.moveTo(bx - Math.cos(kulma) * d0 * 1.5, by - Math.sin(kulma) * d0 * 0.75 + ika * ika * 40); c.lineTo(bx - Math.cos(kulma) * d1 * 1.5, by - Math.sin(kulma) * d1 * 0.75 + ika * ika * 40);
    }
    c.stroke();
    c.strokeStyle = c.fillStyle = '#ffd83a'; c.lineWidth = 2.6; c.beginPath(); c.moveTo(bx, by + 6 + pit); c.lineTo(bx, by + 9); c.stroke();
    c.beginPath(); c.moveTo(bx, by + 2); c.lineTo(bx - 5.5, by + 11); c.lineTo(bx + 5.5, by + 11); c.closePath(); c.fill();
    c.font = '700 13px system-ui,sans-serif'; c.textAlign = 'left'; c.fillText(n(q.g, 1) + ' g', bx + 9, by + 12 + pit * 0.6);
  }
  c.restore(); c.globalAlpha = 1;
  if (!tuore) { c.fillStyle = 'rgba(230,237,242,.75)'; c.font = '13px system-ui,sans-serif'; c.textAlign = 'center'; c.fillText('Anturilta ei tule tietoa', W / 2, 20); }
}

// ---------- pohjakuva: runko alta päin, keula oikealla; väri = simuloitu paine ----------
const mitRunko = x => x < 0.5 ? 1 : Math.pow(Math.max(0, 1 - Math.pow((x - 0.5) / 0.5, 2.4)), 0.8);      // rungon puolileveys kohdassa x (0 perä … 1 keula)
const MIT_PALETTI = [[0, 10, 34, 110], [0.22, 36, 84, 184], [0.5, 132, 142, 168], [1, 255, 216, 58]];
function mitVari(p) {
  for (let i = 1; i < MIT_PALETTI.length; i++) {
    const A = MIT_PALETTI[i - 1], B = MIT_PALETTI[i];
    if (p <= B[0]) { const k = (p - A[0]) / (B[0] - A[0]); return [A[1] + k * (B[1] - A[1]), A[2] + k * (B[2] - A[2]), A[3] + k * (B[3] - A[3])]; }
  }
  return MIT_PALETTI[3].slice(1);
}
// Mallin pulssit tällä hetkellä: tasainen liukupaine nopeudesta ja tuoreet iskut, jotka vaimenevat ja liukuvat perää kohti.
function mitPulssit(nyt) {
  const kn = mitKn(), l = [], trim = mitTuore() ? mit.trim : null;
  if (kn != null && kn > 2) l.push({ x: iskuKohta(kn, trim), i: 0.1 + 0.22 * Math.min(1, kn / 30) ** 2 });
  for (const q of mit.pulssit) { const ika = (nyt - q.t) / 1000; if (ika >= 0 && ika < 1.8) l.push({ x: q.x - 0.25 * ika, i: q.i * Math.exp(-ika / 0.5) }); }
  return l;
}
function mitPiirraPohja(nyt) {
  const a = mitAlusta('#mitPohjaK'); if (!a) return; const { c, W, H } = a;
  if (!mit.ruutu) { mit.ruutu = document.createElement('canvas'); mit.ruutu.width = MIT_GW; mit.ruutu.height = MIT_GH; mit.kuva = mit.ruutu.getContext('2d').createImageData(MIT_GW, MIT_GH); }
  const pl = mitPulssit(nyt), d = mit.kuva.data, pitkin = new Float32Array(MIT_GW), heel = mitTuore() && mit.heel != null ? mit.heel : 0;
  for (let i = 0; i < MIT_GW; i++) {
    const x = (i + 0.5) / MIT_GW, hb = mitRunko(x); let s = 0, lkm = 0;
    for (let j = 0; j < MIT_GH; j++) {
      const yy = 1 - 2 * (j + 0.5) / MIT_GH, sisalla = Math.abs(yy) <= hb, y = hb > 0.05 ? rajaa(yy / hb, -1, 1) : 0, p = Math.min(1, pohjaPaine(x, y, pl, heel) * (0.84 + 0.16 * Math.cos(3 * Math.PI * y))), v = mitVari(p), o = (j * MIT_GW + i) * 4;      // ylin rivi = oikea laita
      d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; d[o + 3] = 255;
      if (sisalla) { s += p; lkm++; }
    }
    pitkin[i] = lkm ? s / lkm * hb : 0;      // keskipaine × leveys = kuorma pituutta kohti (suhteellinen)
  }
  mit.ruutu.getContext('2d').putImageData(mit.kuva, 0, 0);
  const Lp = (W - 32) * 0.76, x0 = (W - Lp) / 2, B = Math.min(54, (W - 32) * 0.16), cy = 18 + B;      // runko 76 % leveydestä: lyhyempi ja leveämpi (käyttäjän toive 2026-12-29)
  const reuna = () => { c.beginPath(); for (let k = 0; k <= 60; k++) { const x = k / 60; c[k ? 'lineTo' : 'moveTo'](x0 + x * Lp, cy - mitRunko(x) * B); } for (let k = 60; k >= 0; k--) { const x = k / 60; c.lineTo(x0 + x * Lp, cy + mitRunko(x) * B); } c.closePath(); };
  c.save(); reuna(); c.clip(); c.imageSmoothingEnabled = true; c.drawImage(mit.ruutu, x0, cy - B, Lp, 2 * B); c.restore();
  reuna(); c.strokeStyle = 'rgba(200,220,232,.55)'; c.lineWidth = 1.2; c.stroke();
  c.setLineDash([5, 5]); c.beginPath(); c.moveTo(x0 - 8, cy); c.lineTo(x0 + Lp + 8, cy); c.strokeStyle = 'rgba(230,237,242,.5)'; c.lineWidth = 1; c.stroke(); c.setLineDash([]);
  c.fillStyle = '#93a4b1'; c.font = '11px system-ui,sans-serif'; c.textAlign = 'left'; c.fillText('perä · oikea laita', x0, 11); c.textAlign = 'right'; c.fillText('keula', x0 + Lp, 11);
  c.textAlign = 'left'; c.fillText('vasen laita', x0, cy + B + 13);
  // väriasteikko: väri vastaa mitatun iskun voimakkuutta
  const ax = W - 16 - 150, ay = cy + B + 6, gr = c.createLinearGradient(ax, 0, ax + 150, 0); for (const s of MIT_PALETTI) gr.addColorStop(s[0], 'rgb(' + s[1] + ',' + s[2] + ',' + s[3] + ')');
  c.fillStyle = gr; c.fillRect(ax, ay, 150, 6); c.fillStyle = '#93a4b1'; c.textAlign = 'center'; c.fillText('0', ax, ay + 18); c.fillText('1 g', ax + 75, ay + 18); c.fillText('2 g', ax + 146, ay + 18);
  // kuorma pitkin runkoa
  const ky = H - 14, kh = Math.max(20, ky - (ay + 40));
  c.fillStyle = '#93a4b1'; c.textAlign = 'left'; c.fillText('Paine pitkin runkoa (suhteellinen)', x0, ky - kh - 6);
  c.beginPath(); c.moveTo(x0, ky); for (let i = 0; i < MIT_GW; i++) c.lineTo(x0 + (i + 0.5) / MIT_GW * Lp, ky - Math.min(1, pitkin[i] / 0.55) * kh); c.lineTo(x0 + Lp, ky);
  c.fillStyle = 'rgba(255,216,58,.18)'; c.fill(); c.strokeStyle = '#ffd83a'; c.lineWidth = 1.6; c.stroke();
  c.beginPath(); c.moveTo(x0, ky + 0.5); c.lineTo(x0 + Lp, ky + 0.5); c.strokeStyle = 'rgba(200,220,232,.4)'; c.lineWidth = 1; c.stroke();
}

// ---------- aikakäyrät: trimmi, pystyliike ja pystykiihtyvyys ----------
function mitPiirraKayrat(nyt) {
  const a = mitAlusta('#mitKayraK'); if (!a) return; const { c, W, H } = a;
  const RIVIT = [['Trimmi', '°', 1, '#9fd3e6', 1, 3], ['Pystyliike', 'm', 2, '#5aa9ff', 2, 0.2], ['Pystykiihtyvyys', 'g', 3, '#ffd83a', 1, 0.5]], h = H / RIVIT.length, x0 = 8, x1 = W - 8, AIKA = 12000;
  c.font = '11px system-ui,sans-serif';
  RIVIT.forEach((r, k) => {
    const yl = k * h + 18, al = (k + 1) * h - 6, arvot = mit.hist.filter(p => p[r[2]] != null && nyt - p[0] <= AIKA);
    let lo = 0, hi = 0;
    if (r[2] === 1) { const ka = arvot.length ? arvot.reduce((s, p) => s + p[1], 0) / arvot.length : 0; lo = ka - r[5]; hi = ka + r[5]; for (const p of arvot) { lo = Math.min(lo, p[1] - 0.5); hi = Math.max(hi, p[1] + 0.5); } }      // trimmi keskiarvonsa ympärillä
    else { let m = r[5]; for (const p of arvot) m = Math.max(m, Math.abs(p[r[2]]) * 1.15); lo = -m; hi = m; }
    const Y = v => al - (v - lo) / (hi - lo) * (al - yl), X = t => x1 - (nyt - t) / AIKA * (x1 - x0);
    c.strokeStyle = 'rgba(147,164,177,.22)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, yl); c.lineTo(x1, yl); c.moveTo(x0, al); c.lineTo(x1, al); c.stroke();
    if (lo < 0 && hi > 0) { c.setLineDash([4, 4]); c.beginPath(); c.moveTo(x0, Y(0)); c.lineTo(x1, Y(0)); c.strokeStyle = 'rgba(147,164,177,.45)'; c.stroke(); c.setLineDash([]); }
    if (arvot.length > 1) { c.beginPath(); arvot.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[r[2]]))); c.strokeStyle = r[3]; c.lineWidth = 1.7; c.lineJoin = 'round'; c.stroke(); }
    const viim = arvot.length ? arvot[arvot.length - 1][r[2]] : null;
    c.fillStyle = r[3]; c.textAlign = 'left'; c.fillText(r[0] + (viim == null ? '' : '  ' + n(viim, r[4]) + ' ' + r[1]), x0, yl - 5);
    c.fillStyle = '#93a4b1'; c.textAlign = 'right'; c.fillText(n(lo, r[4]) + ' … ' + n(hi, r[4]) + ' ' + r[1], x1, yl - 5);
  });
}

// ---------- napit ----------
const MIT_A = {
  mitDemo() { mitDemo(!mit.demo); piirra(); },
  mitNollaaIskut() { mit.isk.nollaa(); mit.viimeIsku = null; mit.pulssit = []; mit.luvutT = 0; ilmoita('Iskut nollattu.'); },
  mitNolla() {
    if (mit.demo) { ilmoita('Kokeilussa kulmia ei voi nollata.'); return; }
    if (!kall.u || Date.now() - kall.aika > 5000) { ilmoita('Asentoanturilta ei tule tietoa, nollaus ei onnistu.'); return; }
    T.as.kallNolla = kall.u; kall.heel = kall.trim = 0; talletaT(); paivitaKall(true); ilmoita('Kulmat nollattu: vene on nyt suorassa.');
  }
};
