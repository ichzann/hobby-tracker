import { rng } from './util.js';

const AVC = ['#ffb3a1', '#ffd36e', '#a9c8ff', '#cdb6ff', '#ffc2dd', '#8ed8f8', '#f7a86b', '#b8e0d2'];

// Everything about an avatar comes from one number, so only that number is stored.
export function mkAv(seed) {
  const r = rng(seed * 9301 + 49297);
  const p = a => Math.floor(r() * a);
  return { c: p(AVC.length), s: p(3), e: p(3), m: p(3), x: p(4) };
}

export function avSvg(seed) {
  const a = mkAv(seed), c = AVC[a.c], k = '#1d1b22';
  let o = '';
  if (a.x === 2) o += `<path d="M13 24L15 7l13 9zM51 24L49 7l-13 9z" fill="${c}"/>`;
  if (a.x === 1) o += `<path d="M32 12V5" stroke="#3d8f55" stroke-width="2.5" stroke-linecap="round"/><path d="M32 6c2-5 9-5 10-2-3 3-7 3-10 2z" fill="#5bb877"/>`;
  o += a.s === 0 ? `<circle cx="32" cy="35" r="24" fill="${c}"/>`
    : a.s === 1 ? `<rect x="8" y="11" width="48" height="48" rx="19" fill="${c}"/>`
    : `<path d="M32 10c15 0 25 9 25 24s-10 25-25 25S7 50 7 34 17 10 32 10z" fill="${c}"/>`;
  o += `<ellipse cx="22" cy="22" rx="9" ry="4.5" fill="#fff" opacity=".35" transform="rotate(-28 22 22)"/>`;
  o += a.e === 0 ? `<circle cx="24" cy="34" r="3" fill="${k}"/><circle cx="40" cy="34" r="3" fill="${k}"/>`
    : a.e === 1 ? `<path d="M20 35q4-5 8 0M36 35q4-5 8 0" stroke="${k}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
    : `<ellipse cx="24" cy="34" rx="3.4" ry="4.4" fill="${k}"/><ellipse cx="40" cy="34" rx="3.4" ry="4.4" fill="${k}"/><circle cx="25.2" cy="32.4" r="1.2" fill="#fff"/><circle cx="41.2" cy="32.4" r="1.2" fill="#fff"/>`;
  o += `<ellipse cx="17" cy="42" rx="4" ry="2.5" fill="#ff6f80" opacity=".45"/><ellipse cx="47" cy="42" rx="4" ry="2.5" fill="#ff6f80" opacity=".45"/>`;
  if (a.x === 3) o += `<circle cx="44" cy="45" r=".9" fill="${k}" opacity=".5"/><circle cx="47" cy="46.5" r=".9" fill="${k}" opacity=".5"/><circle cx="20" cy="45" r=".9" fill="${k}" opacity=".5"/>`;
  o += a.m === 0 ? `<path d="M27 43q5 5 10 0" stroke="${k}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
    : a.m === 1 ? `<path d="M27 42h10q0 7-5 7t-5-7z" fill="${k}"/>`
    : `<circle cx="32" cy="45" r="2.4" fill="${k}"/>`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${o}</svg>`;
}

export const avatar = (seed, size) => `<span class="av" style="width:${size}px;height:${size}px">${avSvg(seed)}</span>`;
