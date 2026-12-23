// Voxel, free English voice, 24 kHz mono. Both operations stay on the
// original score clock. They do not touch notes or external voice packs.
const rate = 24000;

function power(x, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += x[i] * x[i];
  return sum / Math.max(1, end - start);
}

function release(pcm, s, p) {
  const end = Math.min(pcm.length, Math.ceil(p.end * rate));
  const start = Math.max(Math.ceil(p.start * rate), end - 216);
  const n = end - start;
  if (n < 60) return;
  const reference = power(pcm, Math.ceil(s.start * rate), Math.ceil(s.end * rate));
  const deficit = Math.min(.0025, reference * 10 ** (-6 / 10)) - power(pcm, start, end);
  if (!(deficit > 0)) return;
  const radius = Math.exp(-Math.PI * 1600 / rate);
  const c = 2 * radius * Math.cos(2 * Math.PI * 1050 / rate);
  const noise = new Float32Array(n);
  let seed = 97531, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const white = seed / 2147483648;
    const y = (1 - radius) * white + c * y1 - radius * radius * y2;
    const fade = Math.min(1, i / 16, (n - 1 - i) / 45);
    noise[i] = (y + .19 * white) * fade * Math.exp(-(i / rate) / .005);
    y2 = y1;
    y1 = y;
  }
  const gain = Math.sqrt(deficit / power(noise, 0, n));
  for (let i = 0; i < n; ++i) {
    const x = pcm[start + i];
    pcm[start + i] = x + Math.max(-.95 - x, Math.min(.95 - x, noise[i] * gain));
  }
}

// Complement of an eighth-order binomial low pass. Symmetric taps keep the
// two bands aligned. The margins of each vowel never read another phone.
function upper(x, i) {
  if (i < 4 || i + 4 >= x.length) return 0;
  return (
    (186 * x[i] -
      56 * (x[i - 1] + x[i + 1]) -
      28 * (x[i - 2] + x[i + 2]) -
      8 * (x[i - 3] + x[i + 3]) -
      (x[i - 4] + x[i + 4])) /
    256
  );
}

function energy(sum, i, radius) {
  const a = Math.max(0, i - radius);
  const b = Math.min(sum.length - 1, i + radius);
  return (sum[b] - sum[a]) / (b - a) + 1e-12;
}

function gain(ratio, cap) {
  const db = Math.max(-cap, Math.min(cap, 0.65 * 10 * Math.log10(ratio)));
  return 10 ** (db / 20);
}

function fade(i, n) {
  // Protect 10 ms on each side, then fade over another 10 ms.
  const u = Math.max(0, Math.min(1, (Math.min(i, n - 1 - i) - 240) / 240));
  return u * u * (3 - 2 * u);
}

function processVowel(x) {
  const n = x.length;
  if (n < 960) return;
  const power = new Float64Array(n + 1);
  const high = new Float64Array(n + 1);
  const wet = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    power[i + 1] = power[i] + x[i] ** 2;
    high[i + 1] = high[i] + upper(x, i) ** 2;
  }
  if (power[n] < n * 1e-10) return;

  // Compare 16 ms and 54 ms local powers every 2 ms. Interpolate the
  // corrections so the control grid introduces no abrupt gain steps.
  function gains(i) {
    const fast = energy(power, i, 192),
      slow = energy(power, i, 648);
    const level = gain(slow / fast, 1.5);
    const share = energy(high, i, 648) / slow / (energy(high, i, 192) / fast);
    return [level, level * (gain(share, 3.5) - 1)];
  }
  let a = 0,
    b = 0,
    c = 0;
  let before = gains(0);
  for (let i = 0; i < n; i += 48) {
    const next = gains(i + 48);
    for (let k = i; k < Math.min(i + 48, n); k++) {
      const t = (k - i) / 48;
      const level = before[0] + t * (next[0] - before[0]);
      const band = before[1] + t * (next[1] - before[1]);
      const w = fade(k, n);
      const dry = (1 - w) * x[k];
      wet[k] = w * (level * x[k] + band * upper(x, k));
      a += wet[k] ** 2;
      b += wet[k] * dry;
      c += x[k] ** 2 - dry ** 2;
    }
    before = next;
  }

  // Solve ||dry + scale * wet||² = ||x||² with protected margins fixed.
  if (!(a > 0 && c > 0)) return;
  const scale = (Math.sqrt(b * b + a * c) - b) / a;
  for (let i = 0; i < n; i++) {
    const value = (1 - fade(i, n)) * x[i] + scale * wet[i];
    // Skip this vowel if energy matching would clip.
    if (!(Math.abs(value) <= 1)) return;
    wet[i] = value;
  }
  x.set(wet);
}

export function finish(pcm, { phones }) {
  for (let i = 0; i < phones.length; ++i) {
    const p = phones[i], group = p.group;
    if (!group.speech) continue;
    if (i >= 2 && i + 1 < phones.length && p.symbol === 'p' && p.burst &&
        !p.aspirated && !p.damped && group.onset.length === 2 &&
        group.onset[0] === 's' && group.onset[1] === 'p' &&
        p.end <= group.start + 1e-8) {
      const s = phones[i - 2], stop = phones[i - 1];
      if (s.symbol === 's' && stop.symbol === 'p' && s.group === group && stop.group === group)
        release(pcm, s, p);
    } else if (!p.syllabic && group.nucleus.includes(p.symbol)) {
      processVowel(pcm.subarray(Math.ceil(p.start * rate), Math.ceil(p.end * rate)));
    }
  }
}
