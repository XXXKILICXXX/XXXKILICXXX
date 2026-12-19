import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");

const USERNAME = "XXXKILICXXX";
const TODAY = new Date().toISOString().slice(0, 10);

const FALLBACK_METRICS = {
  login: USERNAME,
  repoCount: 10,
  createdYear: "2023",
  totalContributions: 23,
  languages: [
    { name: "TypeScript", count: 2 },
    { name: "JavaScript", count: 3 },
    { name: "Python", count: 1 },
    { name: "C#", count: 1 },
    { name: "HTML", count: 1 },
  ],
  weeklyCounts: Array.from({ length: 52 }, (_, i) => (i >= 46 ? [2, 1, 5, 3, 8, 4][i - 46] : 0)),
  syncedAt: TODAY,
};

const GRAPHQL_QUERY = `
query {
  viewer {
    login
    createdAt
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            contributionCount
          }
        }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER) {
      totalCount
      nodes {
        primaryLanguage {
          name
        }
      }
    }
  }
}
`;

function parseMetrics(payload) {
  const viewer = payload?.data?.viewer;
  if (!viewer) {
    throw new Error("Invalid GraphQL response: missing viewer");
  }

  const repoCount = Number(viewer.repositories?.totalCount ?? 0);
  const createdYear = viewer.createdAt ? String(viewer.createdAt).slice(0, 4) : "2023";
  const calendar = viewer.contributionsCollection?.contributionCalendar;
  const totalContributions = Number(calendar?.totalContributions ?? 0);

  const langCounts = new Map();
  for (const node of viewer.repositories?.nodes ?? []) {
    const lang = node?.primaryLanguage?.name;
    if (!lang) continue;
    langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
  }

  const languages = [...langCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 5);

  const rawWeeks = (calendar?.weeks ?? []).map((w) =>
    (w.contributionDays ?? []).reduce((sum, d) => sum + Number(d?.contributionCount ?? 0), 0),
  );
  const weeklyCounts = rawWeeks.slice(-52);
  while (weeklyCounts.length < 52) {
    weeklyCounts.unshift(0);
  }

  return {
    login: viewer.login || USERNAME,
    repoCount,
    createdYear,
    totalContributions,
    languages,
    weeklyCounts,
    syncedAt: TODAY,
  };
}

async function fetchMetrics() {
  // 1) Try local gh CLI (reads both public and private repos via keyring token)
  try {
    const raw = execFileSync("gh", ["api", "graphql", "-f", `query=${GRAPHQL_QUERY}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    });
    const parsed = parseMetrics(JSON.parse(raw));
    console.log(`[telemetry] Loaded live GitHub metrics via gh CLI (${parsed.repoCount} repos, ${parsed.totalContributions} contribs).`);
    return parsed;
  } catch (err) {
    // Fall through to GITHUB_TOKEN fetch
    void err;
  }

  // 2) Try GITHUB_TOKEN (for GitHub Actions)
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    try {
      const res = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: {
          Authorization: `bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": "XXXKILICXXX-profile-generator",
        },
        body: JSON.stringify({ query: GRAPHQL_QUERY }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseMetrics(json);
      console.log(`[telemetry] Loaded live GitHub metrics via GITHUB_TOKEN (${parsed.repoCount} repos, ${parsed.totalContributions} contribs).`);
      return parsed;
    } catch (err) {
      console.warn(`[telemetry] GITHUB_TOKEN fetch failed: ${err.message}`);
    }
  }

  // 3) Verified offline fallback
  console.warn("[telemetry] Falling back to verified local snapshot.");
  return FALLBACK_METRICS;
}

const THEMES = {
  dark: {
    name: "dark",
    bg: "#0B0D11",
    surface: "#11151C",
    surfaceAlt: "#0F131A",
    border: "#1E2430",
    borderStrong: "#2A3242",
    dot: "#1E2533",
    text: "#F0F4F8",
    textSec: "#A2ACB9",
    textMuted: "#687382",
    accent: "#D4A852",
    accentSoft: "rgba(212,168,82,0.10)",
    accentBorder: "rgba(212,168,82,0.34)",
    accentGlow: "#D4A852",
    live: "#22C55E",
    barEmpty: "#1C222D",
    langs: {
      TypeScript: "#D4A852",
      JavaScript: "#84A7CC",
      Python: "#62AA8E",
      "C#": "#9D8EC4",
      HTML: "#C47D6C",
      CSS: "#6EA2B5",
      Shell: "#8F9CA8",
      Other: "#5C6673",
    },
  },
  light: {
    name: "light",
    bg: "#FAF9F6",
    surface: "#FFFFFF",
    surfaceAlt: "#F4F2EC",
    border: "#E2DFD7",
    borderStrong: "#D1CCC0",
    dot: "#DDDAD0",
    text: "#111318",
    textSec: "#444C59",
    textMuted: "#737B87",
    accent: "#9A6F1F",
    accentSoft: "rgba(154,111,31,0.08)",
    accentBorder: "rgba(154,111,31,0.30)",
    accentGlow: "#9A6F1F",
    live: "#15803D",
    barEmpty: "#E8E5DC",
    langs: {
      TypeScript: "#9A6F1F",
      JavaScript: "#4B739E",
      Python: "#2F7D63",
      "C#": "#6E5B9A",
      HTML: "#A85644",
      CSS: "#3A758A",
      Shell: "#5E6B78",
      Other: "#8A8579",
    },
  },
};

const FONT_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const FONT_MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function cornerTicks(w, h, color, inset = 10, len = 8, opacity = 0.6) {
  const x1 = inset;
  const y1 = inset;
  const x2 = w - inset;
  const y2 = h - inset;
  return `
  <g stroke="${color}" stroke-width="1.2" fill="none" opacity="${opacity}" stroke-linecap="square">
    <path d="M${x1} ${y1 + len} V${y1} H${x1 + len}"/>
    <path d="M${x2 - len} ${y1} H${x2} V${y1 + len}"/>
    <path d="M${x1} ${y2 - len} V${y2} H${x1 + len}"/>
    <path d="M${x2 - len} ${y2} H${x2} V${y2 - len}"/>
  </g>`;
}

function svgHeader(w, h, label, extraStyle = "") {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <style>
    text { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
    ${extraStyle}
  </style>`;
}

function renderHero(t, metrics) {
  const W = 880;
  const H = 276;
  const cx = 742;
  const cy = 132;

  const extraStyle = `
    @keyframes pulseRing {
      0% { transform: scale(1); opacity: 0.7; }
      70% { transform: scale(2.35); opacity: 0; }
      100% { transform: scale(2.35); opacity: 0; }
    }
    @keyframes spinSlow {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes spinRev {
      from { transform: rotate(360deg); }
      to { transform: rotate(0deg); }
    }
    .pulse-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseRing 2.6s ease-out infinite;
    }
    .orbit-cw {
      transform-origin: ${cx}px ${cy}px;
      animation: spinSlow 52s linear infinite;
    }
    .orbit-ccw {
      transform-origin: ${cx}px ${cy}px;
      animation: spinRev 38s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .pulse-ring, .orbit-cw, .orbit-ccw { animation: none; }
    }
  `;

  return `${svgHeader(W, H, "Emirhan Soytürk — Software Engineer & Systems Builder", extraStyle)}
  <defs>
    <clipPath id="hero-clip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14"/>
    </clipPath>
    <pattern id="hero-dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="12" r="0.9" fill="${t.dot}"/>
    </pattern>
    <linearGradient id="hero-top-accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="0"/>
      <stop offset="28%" stop-color="${t.accent}" stop-opacity="0.75"/>
      <stop offset="72%" stop-color="${t.accent}" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="emblem-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${t.accentGlow}" stop-opacity="${t.name === "dark" ? "0.14" : "0.10"}"/>
      <stop offset="100%" stop-color="${t.accentGlow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="hero-side-fade" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${t.bg}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${t.bg}" stop-opacity="0.65"/>
    </linearGradient>
  </defs>

  <g clip-path="url(#hero-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="${t.bg}"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-dots)" opacity="${t.name === "dark" ? "0.75" : "0.85"}"/>
    <rect x="0" y="0" width="${W}" height="1.5" fill="url(#hero-top-accent)"/>

    <!-- Ambient glow behind architectural monogram -->
    <circle cx="${cx}" cy="${cy}" r="96" fill="url(#emblem-glow)"/>

    <!-- Top status bar -->
    <line x1="0" y1="42" x2="${W}" y2="42" stroke="${t.border}" stroke-width="1"/>
    <circle cx="34" cy="21" r="3.5" fill="${t.live}" class="pulse-ring"/>
    <circle cx="34" cy="21" r="3.2" fill="${t.live}"/>
    <text x="48" y="24.5" class="mono" font-size="9.5" letter-spacing="0.11em" fill="${t.textSec}">SYS://ONLINE  ·  41.0082° N, 28.9784° E  ·  ISTANBUL, TR</text>
    <text x="${W - 34}" y="24.5" text-anchor="end" class="mono" font-size="9.5" letter-spacing="0.10em" fill="${t.textMuted}">DOSSIER // ${esc(metrics.syncedAt.slice(0, 4))}  ·  @${esc(metrics.login)}</text>

    <!-- Primary identity block -->
    <line x1="36" y1="78" x2="56" y2="78" stroke="${t.accent}" stroke-width="1.5"/>
    <text x="66" y="81.5" class="mono" font-size="10" font-weight="600" letter-spacing="0.13em" fill="${t.accent}">01 / SOFTWARE ENGINEER &amp; SYSTEMS BUILDER</text>

    <text x="36" y="131" font-size="40" font-weight="700" letter-spacing="-0.02em" fill="${t.text}">EMIRHAN SOYTÜRK</text>

    <rect x="36" y="146" width="44" height="2" rx="1" fill="${t.accent}"/>

    <text x="36" y="175" font-size="13.5" font-weight="400" fill="${t.textSec}">Full-stack web platforms, local-first desktop apps, and developer tooling.</text>
    <text x="36" y="197" font-size="12" font-weight="400" fill="${t.textMuted}">Web platformları, masaüstü sistemler ve geliştirici otomasyon araçları.</text>

    <!-- Right-side precision orbital monogram -->
    <g>
      <circle cx="${cx}" cy="${cy}" r="70" fill="none" stroke="${t.borderStrong}" stroke-width="1" stroke-dasharray="2 7" class="orbit-cw"/>
      <circle cx="${cx}" cy="${cy}" r="57" fill="none" stroke="${t.border}" stroke-width="1"/>
      <g class="orbit-ccw">
        <path d="M${cx - 40.3} ${cy - 40.3} A57 57 0 0 1 ${cx + 40.3} ${cy - 40.3}" fill="none" stroke="${t.accent}" stroke-width="1.4" stroke-linecap="round" opacity="0.72"/>
        <path d="M${cx + 40.3} ${cy + 40.3} A57 57 0 0 1 ${cx - 40.3} ${cy + 40.3}" fill="none" stroke="${t.accent}" stroke-width="1.4" stroke-linecap="round" opacity="0.45"/>
      </g>
      <!-- Cardinal crosshair ticks -->
      <line x1="${cx}" y1="${cy - 63}" x2="${cx}" y2="${cy - 52}" stroke="${t.accent}" stroke-width="1.2"/>
      <line x1="${cx}" y1="${cy + 52}" x2="${cx}" y2="${cy + 63}" stroke="${t.accent}" stroke-width="1.2"/>
      <line x1="${cx - 63}" y1="${cy}" x2="${cx - 52}" y2="${cy}" stroke="${t.accent}" stroke-width="1.2"/>
      <line x1="${cx + 52}" y1="${cy}" x2="${cx + 63}" y2="${cy}" stroke="${t.accent}" stroke-width="1.2"/>
      <!-- Center badge -->
      <circle cx="${cx}" cy="${cy}" r="41" fill="${t.surface}" stroke="${t.accentBorder}" stroke-width="1.2"/>
      <text x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="25" font-weight="700" letter-spacing="0.10em" fill="${t.text}">ES</text>
      <text x="${cx}" y="213" text-anchor="middle" class="mono" font-size="8.2" letter-spacing="0.18em" fill="${t.textMuted}">WEB · DESKTOP · CLI</text>
    </g>

    <!-- Bottom metadata bar -->
    <line x1="0" y1="224" x2="${W}" y2="224" stroke="${t.border}" stroke-width="1"/>
    <line x1="220" y1="224" x2="220" y2="${H}" stroke="${t.border}" stroke-width="1"/>
    <line x1="440" y1="224" x2="440" y2="${H}" stroke="${t.border}" stroke-width="1"/>
    <line x1="660" y1="224" x2="660" y2="${H}" stroke="${t.border}" stroke-width="1"/>

    <text x="36" y="244" class="mono" font-size="8.5" letter-spacing="0.12em" fill="${t.textMuted}">PORTFOLIO</text>
    <text x="36" y="261" font-size="12" font-weight="600" fill="${t.text}">emirhansoyturk.me</text>

    <text x="242" y="244" class="mono" font-size="8.5" letter-spacing="0.12em" fill="${t.textMuted}">CORE STACK</text>
    <text x="242" y="261" font-size="12" font-weight="500" fill="${t.text}">TS · Next.js · Python · C#</text>

    <text x="462" y="244" class="mono" font-size="8.5" letter-spacing="0.12em" fill="${t.textMuted}">DISCIPLINE</text>
    <text x="462" y="261" font-size="12" font-weight="500" fill="${t.text}">Systems &amp; Product Craft</text>

    <text x="682" y="244" class="mono" font-size="8.5" letter-spacing="0.12em" fill="${t.textMuted}">AVAILABILITY</text>
    <circle cx="687" cy="257" r="3" fill="${t.live}"/>
    <text x="697" y="261" font-size="12" font-weight="500" fill="${t.text}">Open to Select Work</text>
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="none" stroke="${t.border}" stroke-width="1"/>
  ${cornerTicks(W, H, t.accent, 11, 8, 0.55)}
</svg>
`;
}

function renderSystems(t) {
  const W = 880;
  const H = 374;

  const cards = [
    {
      index: "01",
      category: "DEV TOOLING",
      status: "ACTIVE",
      title: "PushVault",
      line1: "Backup-first Git & private GitHub automation engine",
      line2: "with secret scanning, .env safety, and MCP panel.",
      stack: "TypeScript · Node.js · MCP · VS Code",
      x: 24,
      y: 56,
    },
    {
      index: "02",
      category: "DESKTOP AI",
      status: "v1.1",
      title: "Voryoqa",
      line1: "Multi-API, multi-model desktop AI assistant built",
      line2: "for Windows with modular providers and local store.",
      stack: "Electron · JavaScript · REST APIs",
      x: 448,
      y: 56,
    },
    {
      index: "03",
      category: "WEB PLATFORM",
      status: "SHIPPED",
      title: "FilmAura",
      line1: "Full-stack cinema discovery platform built with",
      line2: "Next.js 15, React 19, Supabase, and fluid motion.",
      stack: "Next.js 15 · React 19 · Supabase · Auth",
      x: 24,
      y: 214,
    },
    {
      index: "04",
      category: "OPERATIONS SUITE",
      status: "DEPLOYED",
      title: "SYDV & Özer POS",
      line1: "Civic queue management (SYDV) and retail inventory",
      line2: "& cash-register desktop software for daily ops.",
      stack: "C# · .NET · Python · Desktop UI",
      x: 448,
      y: 214,
    },
  ];

  const cardMarkup = cards
    .map((c) => {
      const cw = 408;
      const ch = 144;
      const badgeW = Math.max(54, c.status.length * 7.2 + 16);
      const badgeX = c.x + cw - 20 - badgeW;
      const isLive = c.status === "ACTIVE" || c.status === "DEPLOYED";
      return `
  <g>
    <rect x="${c.x}" y="${c.y}" width="${cw}" height="${ch}" rx="10" fill="${t.surface}" stroke="${t.border}" stroke-width="1"/>
    <line x1="${c.x + 18}" y1="${c.y + 0.8}" x2="${c.x + 76}" y2="${c.y + 0.8}" stroke="${t.accent}" stroke-width="1.5" opacity="0.65"/>

    <!-- Meta row -->
    <text x="${c.x + 20}" y="${c.y + 26}" class="mono" font-size="10" font-weight="600" letter-spacing="0.08em" fill="${t.accent}">${esc(c.index)}</text>
    <line x1="${c.x + 41}" y1="${c.y + 17}" x2="${c.x + 41}" y2="${c.y + 28}" stroke="${t.borderStrong}" stroke-width="1"/>
    <text x="${c.x + 50}" y="${c.y + 26}" class="mono" font-size="9" letter-spacing="0.11em" fill="${t.textMuted}">${esc(c.category)}</text>

    <!-- Status badge -->
    <rect x="${badgeX}" y="${c.y + 13}" width="${badgeW}" height="19" rx="4" fill="${t.accentSoft}" stroke="${t.accentBorder}" stroke-width="0.9"/>
    <text x="${badgeX + badgeW / 2}" y="${c.y + 25.5}" text-anchor="middle" class="mono" font-size="8.2" font-weight="600" letter-spacing="0.10em" fill="${isLive ? t.accent : t.textSec}">${esc(c.status)}</text>

    <!-- Title & copy -->
    <text x="${c.x + 20}" y="${c.y + 58}" font-size="18.5" font-weight="700" letter-spacing="-0.015em" fill="${t.text}">${esc(c.title)}</text>
    <text x="${c.x + 20}" y="${c.y + 80}" font-size="12" fill="${t.textSec}">
      <tspan x="${c.x + 20}" dy="0">${esc(c.line1)}</tspan>
      <tspan x="${c.x + 20}" dy="17">${esc(c.line2)}</tspan>
    </text>

    <!-- Footer divider & stack -->
    <line x1="${c.x + 20}" y1="${c.y + 112}" x2="${c.x + cw - 20}" y2="${c.y + 112}" stroke="${t.border}" stroke-width="1"/>
    <text x="${c.x + 20}" y="${c.y + 130}" class="mono" font-size="9.5" letter-spacing="0.03em" fill="${t.textMuted}">${esc(c.stack)}</text>
    <text x="${c.x + cw - 20}" y="${c.y + 130}" text-anchor="end" class="mono" font-size="9" letter-spacing="0.06em" fill="${t.borderStrong}">[${esc(c.index)}/04]</text>
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "Selected Systems — PushVault, Voryoqa, FilmAura, SYDV and Özer POS")}
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>

  <text x="24" y="27" class="mono" font-size="10" font-weight="600" letter-spacing="0.13em" fill="${t.accent}">02 / SELECTED SYSTEMS</text>
  <text x="${W - 24}" y="27" text-anchor="end" class="mono" font-size="9.5" letter-spacing="0.10em" fill="${t.textMuted}">PRODUCTION &amp; TOOLING BUILDS</text>
  <line x1="24" y1="42" x2="${W - 24}" y2="42" stroke="${t.border}" stroke-width="1"/>

  ${cardMarkup}
</svg>
`;
}

function renderTelemetry(t, metrics) {
  const W = 880;
  const H = 228;

  const tiles = [
    { label: "REPOSITORIES", value: String(metrics.repoCount).padStart(2, "0"), sub: "Private & Public", x: 24, y: 56 },
    { label: "CONTRIBUTIONS", value: `${metrics.totalContributions}+`, sub: "Last 12 Months", x: 206, y: 56 },
    { label: "SYSTEM DOMAINS", value: "04", sub: "Web · Desk · CLI · Game", x: 24, y: 140 },
    { label: "ACTIVE SINCE", value: metrics.createdYear, sub: "Istanbul, UTC+3", x: 206, y: 140 },
  ];

  const tileMarkup = tiles
    .map(
      (tile) => `
  <g>
    <rect x="${tile.x}" y="${tile.y}" width="170" height="72" rx="10" fill="${t.surface}" stroke="${t.border}" stroke-width="1"/>
    <text x="${tile.x + 16}" y="${tile.y + 20}" class="mono" font-size="8.2" letter-spacing="0.11em" fill="${t.textMuted}">${esc(tile.label)}</text>
    <text x="${tile.x + 16}" y="${tile.y + 47}" font-size="25" font-weight="700" letter-spacing="-0.02em" fill="${t.text}">${esc(tile.value)}</text>
    <text x="${tile.x + 16}" y="${tile.y + 62}" class="mono" font-size="8.2" letter-spacing="0.04em" fill="${t.textSec}">${esc(tile.sub)}</text>
  </g>`,
    )
    .join("");

  // Language distribution bar
  const langs = metrics.languages.length > 0 ? metrics.languages : FALLBACK_METRICS.languages;
  const totalLangRepos = langs.reduce((sum, l) => sum + l.count, 0) || 1;
  const barX = 412;
  const barY = 84;
  const barW = 424;
  const barH = 9;
  const gap = 3;
  const usableW = barW - gap * Math.max(0, langs.length - 1);

  let cursorX = barX;
  const barSegments = langs
    .map((l, idx) => {
      const isLast = idx === langs.length - 1;
      const segW = isLast
        ? Math.max(6, barX + barW - cursorX)
        : Math.max(8, Math.round((l.count / totalLangRepos) * usableW));
      const color = t.langs[l.name] || t.langs.Other;
      const el = `<rect x="${cursorX}" y="${barY}" width="${segW}" height="${barH}" rx="2.5" fill="${color}"/>`;
      cursorX += segW + gap;
      return el;
    })
    .join("");

  const approxItemW = langs.map((l) => {
    const pct = Math.round((l.count / totalLangRepos) * 100);
    return 11 + `${l.name} ${pct}%`.length * 5.25;
  });
  const totalItemsW = approxItemW.reduce((sum, w) => sum + w, 0);
  const legendGap =
    langs.length > 1 ? Math.max(10, (barW - totalItemsW) / (langs.length - 1)) : 0;
  let legendX = barX;
  const legendMarkup = langs
    .map((l, idx) => {
      const color = t.langs[l.name] || t.langs.Other;
      const pct = Math.round((l.count / totalLangRepos) * 100);
      const lx = Math.round(legendX);
      legendX += approxItemW[idx] + legendGap;
      return `
    <g>
      <rect x="${lx}" y="106" width="7" height="7" rx="1.5" fill="${color}"/>
      <text x="${lx + 11}" y="112.5" class="mono" font-size="8.6" fill="${t.textSec}">${esc(l.name)} <tspan fill="${t.textMuted}">${pct}%</tspan></text>
    </g>`;
    })
    .join("");

  // 52-week pulse sparkline
  const weeks = metrics.weeklyCounts;
  const maxWeek = Math.max(1, ...weeks);
  const activeWeeks = weeks.filter((v) => v > 0).length;
  const rawMax = Math.max(...weeks);
  const pulseX = 412;
  const pulseBottom = 200;
  const pulseMaxH = 29;
  const step = 424 / 52;
  const pBarW = Math.max(3.6, step - 2.6);

  const pulseBars = weeks
    .map((count, i) => {
      const x = (pulseX + i * step).toFixed(1);
      if (count === 0) {
        return `<rect x="${x}" y="${pulseBottom - 3}" width="${pBarW.toFixed(1)}" height="3" rx="1" fill="${t.barEmpty}"/>`;
      }
      const h = Math.max(6, Math.round((count / maxWeek) * pulseMaxH));
      const opacity = (0.45 + 0.55 * (count / maxWeek)).toFixed(2);
      return `<rect x="${x}" y="${pulseBottom - h}" width="${pBarW.toFixed(1)}" height="${h}" rx="1.2" fill="${t.accent}" opacity="${opacity}"/>`;
    })
    .join("");

  return `${svgHeader(W, H, "Live GitHub Telemetry and Language Distribution")}
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>

  <text x="24" y="27" class="mono" font-size="10" font-weight="600" letter-spacing="0.13em" fill="${t.accent}">03 / LIVE TELEMETRY</text>
  <text x="${W - 24}" y="27" text-anchor="end" class="mono" font-size="9.5" letter-spacing="0.10em" fill="${t.textMuted}">GITHUB GRAPHQL SYNC · ${esc(metrics.syncedAt)}</text>
  <line x1="24" y1="42" x2="${W - 24}" y2="42" stroke="${t.border}" stroke-width="1"/>

  ${tileMarkup}

  <!-- Language distribution panel -->
  <rect x="392" y="56" width="464" height="72" rx="10" fill="${t.surface}" stroke="${t.border}" stroke-width="1"/>
  <text x="412" y="74" class="mono" font-size="8.2" letter-spacing="0.11em" fill="${t.textMuted}">LANGUAGE DISTRIBUTION</text>
  <text x="836" y="74" text-anchor="end" class="mono" font-size="8.2" letter-spacing="0.08em" fill="${t.textMuted}">${totalLangRepos} CODED REPOS</text>
  ${barSegments}
  ${legendMarkup}

  <!-- 52-week activity pulse panel -->
  <rect x="392" y="140" width="464" height="72" rx="10" fill="${t.surface}" stroke="${t.border}" stroke-width="1"/>
  <text x="412" y="158" class="mono" font-size="8.2" letter-spacing="0.11em" fill="${t.textMuted}">52-WEEK ACTIVITY PULSE</text>
  <text x="836" y="158" text-anchor="end" class="mono" font-size="8.2" letter-spacing="0.08em" fill="${t.textMuted}">PEAK ${rawMax}/WK · ${activeWeeks} ACTIVE WKS</text>
  ${pulseBars}
</svg>
`;
}

function renderStack(t) {
  const W = 880;
  const H = 228;

  const columns = [
    {
      index: "01",
      title: "INTERFACE",
      items: ["TypeScript", "Next.js 15", "React 19", "Tailwind CSS", "Framer Motion"],
    },
    {
      index: "02",
      title: "BACKEND & DATA",
      items: ["Node.js", "Python", "PostgreSQL", "Supabase", "REST / GraphQL"],
    },
    {
      index: "03",
      title: "DESKTOP & GAME",
      items: ["Electron", "C# / .NET", "Unity Server Plugins", "Windows Tooling", "PowerShell"],
    },
    {
      index: "04",
      title: "AUTOMATION & AI",
      items: ["MCP Servers", "VS Code Extensions", "Git & GitHub CLI", "OpenAI / Claude APIs", "GitHub Actions"],
    },
  ];

  const colW = 208;
  const startX = 24;

  const colsMarkup = columns
    .map((col, i) => {
      const x = startX + i * colW;
      const divider =
        i > 0
          ? `<line x1="${x}" y1="58" x2="${x}" y2="206" stroke="${t.border}" stroke-width="1"/>`
          : "";
      const pad = i === 0 ? 0 : 20;
      const tx = x + pad;
      const itemsMarkup = col.items
        .map(
          (item, j) => `
      <rect x="${tx}" y="${99 + j * 23}" width="4" height="4" rx="1" fill="${t.accent}" opacity="0.78"/>
      <text x="${tx + 12}" y="${104 + j * 23}" font-size="12.2" font-weight="400" fill="${t.textSec}">${esc(item)}</text>`,
        )
        .join("");

      return `
  <g>
    ${divider}
    <text x="${tx}" y="70" class="mono" font-size="9.5" font-weight="600" letter-spacing="0.10em" fill="${t.accent}">${esc(col.index)} <tspan fill="${t.text}">${esc(col.title)}</tspan></text>
    <line x1="${tx}" y1="80" x2="${tx + 24}" y2="80" stroke="${t.accent}" stroke-width="1.4" opacity="0.6"/>
    ${itemsMarkup}
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "Architecture and Technology Stack")}
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>

  <text x="24" y="27" class="mono" font-size="10" font-weight="600" letter-spacing="0.13em" fill="${t.accent}">04 / ARCHITECTURE &amp; STACK</text>
  <text x="${W - 24}" y="27" text-anchor="end" class="mono" font-size="9.5" letter-spacing="0.10em" fill="${t.textMuted}">DAILY DRIVERS BY LAYER</text>
  <line x1="24" y1="42" x2="${W - 24}" y2="42" stroke="${t.border}" stroke-width="1"/>

  ${colsMarkup}
</svg>
`;
}

function renderFooter(t, metrics) {
  const W = 880;
  const H = 68;

  return `${svgHeader(W, H, "Emirhan Soytürk Profile Footer")}
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>
  ${cornerTicks(W, H, t.accent, 9, 6, 0.45)}

  <text x="28" y="29" class="mono" font-size="10" font-weight="600" letter-spacing="0.10em" fill="${t.text}">EMIRHAN SOYTÜRK  ·  ISTANBUL, TÜRKİYE</text>
  <text x="${W - 28}" y="29" text-anchor="end" class="mono" font-size="10" font-weight="600" letter-spacing="0.08em" fill="${t.accent}">emirhansoyturk.me  ·  @${esc(metrics.login)}</text>

  <text x="28" y="47" class="mono" font-size="8.4" letter-spacing="0.12em" fill="${t.textMuted}">BESPOKE SVG SYSTEM  ·  ZERO THIRD-PARTY STAT PROXIES</text>
  <text x="${W - 28}" y="47" text-anchor="end" class="mono" font-size="8.4" letter-spacing="0.10em" fill="${t.textMuted}">SYNCED ${esc(metrics.syncedAt)}</text>
</svg>
`;
}

async function main() {
  const metrics = await fetchMetrics();
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const outputs = [
    ["hero-dark.svg", renderHero(THEMES.dark, metrics)],
    ["hero-light.svg", renderHero(THEMES.light, metrics)],
    ["systems-dark.svg", renderSystems(THEMES.dark)],
    ["systems-light.svg", renderSystems(THEMES.light)],
    ["telemetry-dark.svg", renderTelemetry(THEMES.dark, metrics)],
    ["telemetry-light.svg", renderTelemetry(THEMES.light, metrics)],
    ["stack-dark.svg", renderStack(THEMES.dark)],
    ["stack-light.svg", renderStack(THEMES.light)],
    ["footer-dark.svg", renderFooter(THEMES.dark, metrics)],
    ["footer-light.svg", renderFooter(THEMES.light, metrics)],
  ];

  for (const [name, svg] of outputs) {
    const outPath = path.join(ASSETS_DIR, name);
    fs.writeFileSync(outPath, svg, "utf8");
    console.log(`[generated] assets/${name} (${svg.length} bytes)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
