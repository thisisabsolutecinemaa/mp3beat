// Кодировщики: Float32Array (моно, нужная частота) -> выражение от t
// только ASCII, чтобы код не портился при копировании и в плеерах
const hex = (v, n) => v.toString(16).padStart(n, '0');

// 1 символ на сэмпл: 91 уровень, печатные ASCII без кавычки и обратной косой черты
function encodeSamples(x, mode) {
  let s = '';
  for (const v of x) {
    const c = Math.round((Math.max(-1, Math.min(1, v)) + 1) * 45) + 35;
    s += String.fromCharCode(c >= 92 ? c + 1 : c);
  }
  const get = `(c=>c-35-(c>92))("${s}".charCodeAt(t%${x.length}))`;
  return mode === 'byte' ? `${get}*17/6` : `${get}/45-1`;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j |= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let l = 2; l <= n; l <<= 1)
    for (let i = 0; i < n; i += l)
      for (let k = 0; k < l / 2; k++) {
        const a = -2 * Math.PI * k / l, c = Math.cos(a), s = Math.sin(a);
        const p = i + k, q = p + l / 2;
        const r = re[q] * c - im[q] * s, m = re[q] * s + im[q] * c;
        re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m;
      }
}

function encodeSynth(x, rate, mode, voices, drums) {
  const N = 1024, hop = Math.round(rate / 25), frames = Math.ceil(x.length / hop);
  const data = [], noise = [], past = [];
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++)
      re[i] = (x[f * hop + i - (N - hop >> 1)] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    const mag = Array.from({ length: N / 2 }, (_, i) => Math.hypot(re[i], im[i]) * 4 / N);
    const peaks = [];
    for (let i = 2; i < N / 2 - 1; i++) {
      if (mag[i] > mag[i - 1] && mag[i] >= mag[i + 1]) {
        const d = 0.5 * (mag[i - 1] - mag[i + 1]) / (mag[i - 1] - 2 * mag[i] + mag[i + 1] || 1);
        peaks.push([(i + d) * rate / N, mag[i]]);
      }
    }
    // шум: всплески энергии выше 2 кГц относительно предыдущих кадров (тарелки, малый барабан)
    const hf = Math.sqrt(mag.reduce((s, m, i) => i * rate / N > 2000 ? s + m * m : s, 0));
    const base = past.length ? past.reduce((s, v) => s + v, 0) / past.length : 0;
    noise.push(Math.min(255, Math.round(Math.max(0, hf - base) * 255)));
    past.push(hf); if (past.length > 6) past.shift();
    peaks.sort((a, b) => b[1] - a[1]);
    for (let v = 0; v < voices; v++) {
      const [hz, a] = peaks[v] || [0, 0];
      data.push([Math.round(hz), Math.min(255, Math.round(a * 255))]);
    }
  }
  const sum = Math.max(1, ...Array.from({ length: frames }, (_, f) =>
    data.slice(f * voices, (f + 1) * voices).reduce((s, d) => s + d[1] / 255, drums ? noise[f] / 255 : 0)));
  const s = data.map(d => hex(d[0], 3) + hex(d[1], 2)).join('');
  const wave = mode === 'byte' ? `((t*h*2/${rate}&1)*2-1)` : `Math.sin(t*h*${2 * Math.PI / rate})`;
  // псевдослучайный шум, затухающий внутри кадра
  const hit = drums ? `o+=parseInt("${noise.map(v => hex(v, 2)).join('')}".substr((t/${hop}|0)%${frames}*2,2),16)/255*(1-t%${hop}/${hop})*(Math.sin(t*12.9898)*43758.5453%1);` : '';
  const expr = `(d=>{let o=0,p=(t/${hop}|0)%${frames}*${voices * 5};for(let v=0;v<${voices};v++){let q=p+v*5,h=parseInt(d.substr(q,3),16),a=parseInt(d.substr(q+3,2),16)/255;o+=a*${wave}}${hit}return o/${sum.toFixed(3)}})("${s}")`;
  return mode === 'byte' ? `${expr}*127+128` : expr;
}
if (typeof module !== 'undefined') module.exports = { encodeSamples, encodeSynth };
