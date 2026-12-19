import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");

const USERNAME = "XXXKILICXXX";
const AVATAR_URL = "https://avatars.githubusercontent.com/u/132832458?v=4&s=256";
const TODAY = new Date().toISOString().slice(0, 10);

const FALLBACK_METRICS = {
  login: USERNAME,
  avatarUrl: AVATAR_URL,
  repoCount: 10,
  createdYear: "2023",
  totalContributions: 23,
  languages: [
    { name: "JavaScript", count: 3 },
    { name: "TypeScript", count: 2 },
    { name: "C#", count: 1 },
    { name: "HTML", count: 1 },
    { name: "Python", count: 1 },
  ],
  weeklyCounts: Array.from({ length: 52 }, (_, i) => (i >= 46 ? [2, 1, 5, 3, 11, 4][i - 46] : 0)),
  syncedAt: TODAY,
};

const GRAPHQL_QUERY = `
query {
  viewer {
    login
    avatarUrl(size: 256)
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
    avatarUrl: viewer.avatarUrl || AVATAR_URL,
    repoCount,
    createdYear,
    totalContributions,
    languages,
    weeklyCounts,
    syncedAt: TODAY,
  };
}

async function fetchMetrics() {
  try {
    const raw = execFileSync("gh", ["api", "graphql", "-f", `query=${GRAPHQL_QUERY}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    });
    const parsed = parseMetrics(JSON.parse(raw));
    console.log(`[telemetry] Loaded live GitHub metrics via gh CLI (${parsed.repoCount} repos, ${parsed.totalContributions} contribs).`);
    return parsed;
  } catch {
    // Fall through to token fetch
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    try {
      const res = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: {
          Authorization: `bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": `${USERNAME}-profile-generator`,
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

  console.warn("[telemetry] Falling back to verified local snapshot.");
  return FALLBACK_METRICS;
}

async function fetchAvatarDataUri(url) {
  const target = url || AVATAR_URL;
  try {
    const res = await fetch(target, {
      headers: { "User-Agent": `${USERNAME}-profile-generator` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim() || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    console.log(`[avatar] Embedded real GitHub avatar (${contentType}, ${buf.length} bytes).`);
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch (err) {
    console.warn(`[avatar] Fetch failed (${err.message}); using geometric eclipse fallback.`);
    return null;
  }
}

const THEMES = {
  dark: {
    name: "dark",
    bgTop: "#131A26",
    bgBottom: "#0E131C",
    bg: "#11161F",
    surface: "#17202E",
    surfaceAlt: "#131A26",
    border: "#253145",
    borderStrong: "#35455F",
    dot: "#233046",
    text: "#F6F8FA",
    textSec: "#B6C2D2",
    textMuted: "#7E8B9E",
    accent: "#E0B45A",
    accentBright: "#F0CA78",
    accentSoft: "rgba(224,180,90,0.14)",
    accentBorder: "rgba(224,180,90,0.48)",
    live: "#22C55E",
    barEmpty: "#212B3B",
    langs: {
      TypeScript: "#E0B45A",
      JavaScript: "#7FB0E3",
      Python: "#5EC49D",
      "C#": "#A896DB",
      HTML: "#D9826C",
      CSS: "#68AFC9",
      Shell: "#9AA8B8",
      Other: "#687687",
    },
  },
  light: {
    name: "light",
    bgTop: "#FCFBF8",
    bgBottom: "#F6F3EC",
    bg: "#FAF8F4",
    surface: "#FFFFFF",
    surfaceAlt: "#F3EFE7",
    border: "#DDD8CC",
    borderStrong: "#C8C1B1",
    dot: "#DCD6C8",
    text: "#111318",
    textSec: "#3E4652",
    textMuted: "#6B7482",
    accent: "#9A6F1F",
    accentBright: "#B3842B",
    accentSoft: "rgba(154,111,31,0.10)",
    accentBorder: "rgba(154,111,31,0.40)",
    live: "#15803D",
    barEmpty: "#E6E1D5",
    langs: {
      TypeScript: "#9A6F1F",
      JavaScript: "#3E6FA3",
      Python: "#26785D",
      "C#": "#67529A",
      HTML: "#B04E38",
      CSS: "#2F708A",
      Shell: "#5B6875",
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

function cornerTicks(w, h, color, inset = 11, len = 9, opacity = 0.7) {
  const x1 = inset;
  const y1 = inset;
  const x2 = w - inset;
  const y2 = h - inset;
  return `
  <g stroke="${color}" stroke-width="1.4" fill="none" opacity="${opacity}" stroke-linecap="square">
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

function renderNavPill(t, label, active) {
  const W = 98;
  const H = 28;
  const fill = active ? t.accentSoft : t.surface;
  const stroke = active ? t.accentBorder : t.border;
  const textFill = active ? (t.name === "dark" ? t.accentBright : t.accent) : t.textSec;
  const dot = active
    ? `<circle cx="15" cy="${H / 2}" r="3" fill="${t.accent}"/>`
    : `<circle cx="15" cy="${H / 2}" r="2.4" fill="none" stroke="${t.textMuted}" stroke-width="1"/>`;
  return `${svgHeader(W, H, `Switch language to ${label}`)}
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
  ${dot}
  <text x="56" y="17.5" text-anchor="middle" class="mono" font-size="9.5" font-weight="${active ? "700" : "600"}" letter-spacing="0.11em" fill="${textFill}">${esc(label)}</text>
</svg>
`;
}

function renderHero(t, metrics, avatarDataUri) {
  const W = 1000;
  const H = 326;
  const cx = 834;
  const cy = 148;
  const rAvatar = 62;

  const extraStyle = `
    @keyframes pulseRing {
      0% { transform: scale(1); opacity: 0.78; }
      70% { transform: scale(2.45); opacity: 0; }
      100% { transform: scale(2.45); opacity: 0; }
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
      animation: spinSlow 54s linear infinite;
    }
    .orbit-ccw {
      transform-origin: ${cx}px ${cy}px;
      animation: spinRev 38s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .pulse-ring, .orbit-cw, .orbit-ccw { animation: none; }
    }
  `;

  const avatarInner = avatarDataUri
    ? `<image href="${avatarDataUri}" x="${cx - rAvatar}" y="${cy - rAvatar}" width="${rAvatar * 2}" height="${rAvatar * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatar-clip)"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${rAvatar}" fill="${t.surface}" clip-path="url(#avatar-clip)"/>
       <circle cx="${cx + 10}" cy="${cy - 8}" r="36" fill="${t.accent}" opacity="0.22" clip-path="url(#avatar-clip)"/>
       <circle cx="${cx - 4}" cy="${cy - 10}" r="34" fill="${t.bg}" clip-path="url(#avatar-clip)"/>`;

  const titleFill = t.name === "dark" ? "url(#hero-title-grad)" : t.text;

  return `${svgHeader(W, H, "Welcome to XXXKILICXXX's GitHub Profile", extraStyle)}
  <defs>
    <clipPath id="hero-clip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <clipPath id="avatar-clip">
      <circle cx="${cx}" cy="${cy}" r="${rAvatar}"/>
    </clipPath>
    <pattern id="hero-dots" width="26" height="26" patternUnits="userSpaceOnUse">
      <circle cx="13" cy="13" r="1.0" fill="${t.dot}"/>
    </pattern>
    <linearGradient id="hero-bg-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${t.bgTop}"/>
      <stop offset="100%" stop-color="${t.bgBottom}"/>
    </linearGradient>
    <linearGradient id="hero-top-accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="0"/>
      <stop offset="25%" stop-color="${t.accent}" stop-opacity="0.9"/>
      <stop offset="75%" stop-color="${t.accent}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hero-title-grad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#CBD5E1"/>
    </linearGradient>
    <radialGradient id="avatar-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="${t.name === "dark" ? "0.26" : "0.14"}"/>
      <stop offset="58%" stop-color="${t.accent}" stop-opacity="${t.name === "dark" ? "0.08" : "0.04"}"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="left-ambient" cx="20%" cy="40%" r="50%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="${t.name === "dark" ? "0.07" : "0.04"}"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g clip-path="url(#hero-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-bg-grad)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-dots)" opacity="${t.name === "dark" ? "0.8" : "0.75"}"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#left-ambient)"/>
    <rect x="0" y="0" width="${W}" height="2" fill="url(#hero-top-accent)"/>

    <!-- Ambient glow behind avatar -->
    <circle cx="${cx}" cy="${cy}" r="118" fill="url(#avatar-glow)"/>

    <!-- Top status bar -->
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${t.border}" stroke-width="1"/>
    <circle cx="38" cy="23" r="3.6" fill="${t.live}" class="pulse-ring"/>
    <circle cx="38" cy="23" r="3.4" fill="${t.live}"/>
    <text x="53" y="26.5" class="mono" font-size="10.2" font-weight="600" letter-spacing="0.12em" fill="${t.text}">WELCOME TO MY PROFILE</text>
    <text x="234" y="26.5" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${t.textMuted}">·  41.0082° N, 28.9784° E  ·  ISTANBUL, TR</text>
    <text x="${W - 38}" y="26.5" text-anchor="end" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${t.textMuted}">ONLINE // ${esc(metrics.syncedAt.slice(0, 4))}  ·  @${esc(metrics.login)}</text>

    <!-- Primary identity block -->
    <line x1="42" y1="88" x2="66" y2="88" stroke="${t.accent}" stroke-width="1.8"/>
    <text x="77" y="92" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.14em" fill="${t.accent}">01 / SOFTWARE ENGINEER &amp; SYSTEMS BUILDER</text>

    <text x="42" y="152" font-size="52" font-weight="800" letter-spacing="-0.02em" fill="${titleFill}">${esc(metrics.login)}</text>

    <rect x="42" y="170" width="58" height="2.6" rx="1.3" fill="${t.accent}"/>

    <text x="42" y="204" font-size="15.5" font-weight="500" fill="${t.textSec}">Building full-stack web platforms, desktop systems, and developer tooling.</text>
    <text x="42" y="229" font-size="13.5" font-weight="400" fill="${t.textMuted}">Welcome to my corner of GitHub — focused on clean architecture and craft.</text>

    <!-- Right-side orbital frame with REAL GitHub profile avatar -->
    <g>
      <circle cx="${cx}" cy="${cy}" r="85" fill="none" stroke="${t.borderStrong}" stroke-width="1.1" stroke-dasharray="2.5 7.5" class="orbit-cw"/>
      <circle cx="${cx}" cy="${cy}" r="73" fill="none" stroke="${t.border}" stroke-width="1"/>
      <g class="orbit-ccw">
        <path d="M${(cx - 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)} A73 73 0 0 1 ${(cx + 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)}" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linecap="round" opacity="0.88"/>
        <path d="M${(cx + 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)} A73 73 0 0 1 ${(cx - 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)}" fill="none" stroke="${t.accent}" stroke-width="1.6" stroke-linecap="round" opacity="0.52"/>
      </g>
      <!-- Cardinal crosshair ticks -->
      <line x1="${cx}" y1="${cy - 79}" x2="${cx}" y2="${cy - 67}" stroke="${t.accent}" stroke-width="1.4"/>
      <line x1="${cx}" y1="${cy + 67}" x2="${cx}" y2="${cy + 79}" stroke="${t.accent}" stroke-width="1.4"/>
      <line x1="${cx - 79}" y1="${cy}" x2="${cx - 67}" y2="${cy}" stroke="${t.accent}" stroke-width="1.4"/>
      <line x1="${cx + 67}" y1="${cy}" x2="${cx + 79}" y2="${cy}" stroke="${t.accent}" stroke-width="1.4"/>

      <!-- Avatar backdrop + real avatar image -->
      <circle cx="${cx}" cy="${cy}" r="${rAvatar + 2}" fill="${t.surface}"/>
      ${avatarInner}
      <circle cx="${cx}" cy="${cy}" r="${rAvatar}" fill="none" stroke="${t.accentBorder}" stroke-width="1.8"/>

      <text x="${cx}" y="246" text-anchor="middle" class="mono" font-size="9.5" font-weight="600" letter-spacing="0.16em" fill="${t.textMuted}">@${esc(metrics.login)}</text>
    </g>

    <!-- Bottom metadata bar -->
    <rect x="0" y="266" width="${W}" height="60" fill="${t.surfaceAlt}" opacity="0.72"/>
    <line x1="0" y1="266" x2="${W}" y2="266" stroke="${t.border}" stroke-width="1"/>
    <line x1="250" y1="266" x2="250" y2="${H}" stroke="${t.border}" stroke-width="1"/>
    <line x1="500" y1="266" x2="500" y2="${H}" stroke="${t.border}" stroke-width="1"/>
    <line x1="750" y1="266" x2="750" y2="${H}" stroke="${t.border}" stroke-width="1"/>

    <text x="42" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${t.textMuted}">HANDLE</text>
    <text x="42" y="309" font-size="13.5" font-weight="600" fill="${t.text}">@${esc(metrics.login)}</text>

    <text x="276" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${t.textMuted}">LOCATION</text>
    <text x="276" y="309" font-size="13.5" font-weight="600" fill="${t.text}">Istanbul, Türkiye</text>

    <text x="526" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${t.textMuted}">DISCIPLINE</text>
    <text x="526" y="309" font-size="13.5" font-weight="600" fill="${t.text}">Full-Stack &amp; Systems</text>

    <text x="776" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${t.textMuted}">STATUS</text>
    <circle cx="781" cy="304.5" r="3.4" fill="${t.live}"/>
    <text x="793" y="309" font-size="13.5" font-weight="600" fill="${t.text}">Building &amp; Exploring</text>
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${t.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, t.accent, 12, 9, 0.72)}
</svg>
`;
}

function craftIcon(type, color) {
  switch (type) {
    case "web":
      return `
        <rect x="0" y="1" width="22" height="17" rx="3" fill="none" stroke="${color}" stroke-width="1.5"/>
        <line x1="0" y1="6" x2="22" y2="6" stroke="${color}" stroke-width="1.2" opacity="0.7"/>
        <circle cx="4" cy="3.5" r="0.9" fill="${color}"/>
        <circle cx="7" cy="3.5" r="0.9" fill="${color}"/>
        <path d="M8 10.5 L5.5 12.5 L8 14.5 M14 10.5 L16.5 12.5 L14 14.5" fill="none" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "desktop":
      return `
        <rect x="1" y="1" width="20" height="13.5" rx="2.5" fill="none" stroke="${color}" stroke-width="1.5"/>
        <line x1="7" y1="18.5" x2="15" y2="18.5" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="11" y1="14.5" x2="11" y2="18.5" stroke="${color}" stroke-width="1.5"/>
        <rect x="5" y="5" width="5" height="5" rx="1" fill="${color}" opacity="0.45"/>
        <line x1="12.5" y1="6.2" x2="17.5" y2="6.2" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/>
        <line x1="12.5" y1="9.2" x2="16" y2="9.2" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/>`;
    case "tooling":
      return `
        <rect x="0.5" y="1" width="21" height="17" rx="3" fill="none" stroke="${color}" stroke-width="1.5"/>
        <path d="M5.5 7 L9.5 10 L5.5 13" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="12" y1="13" x2="16.5" y2="13" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>`;
    case "ai":
    default:
      return `
        <circle cx="11" cy="9.5" r="3" fill="none" stroke="${color}" stroke-width="1.5"/>
        <circle cx="3" cy="4" r="1.8" fill="${color}" opacity="0.75"/>
        <circle cx="19" cy="4" r="1.8" fill="${color}" opacity="0.75"/>
        <circle cx="3" cy="15.5" r="1.8" fill="${color}" opacity="0.75"/>
        <circle cx="19" cy="15.5" r="1.8" fill="${color}" opacity="0.75"/>
        <line x1="4.5" y1="5.2" x2="8.5" y2="7.8" stroke="${color}" stroke-width="1.2" opacity="0.75"/>
        <line x1="17.5" y1="5.2" x2="13.5" y2="7.8" stroke="${color}" stroke-width="1.2" opacity="0.75"/>
        <line x1="4.5" y1="14.3" x2="8.5" y2="11.2" stroke="${color}" stroke-width="1.2" opacity="0.75"/>
        <line x1="17.5" y1="14.3" x2="13.5" y2="11.2" stroke="${color}" stroke-width="1.2" opacity="0.75"/>`;
  }
}

function renderCraft(t) {
  const W = 1000;
  const H = 362;

  const cards = [
    {
      index: "01",
      icon: "web",
      tag: "FULL-STACK WEB",
      title: "Web Platforms",
      line1: "Production full-stack interfaces, App Router backends,",
      line2: "authentication flows, and responsive motion systems.",
      stack: "Next.js  ·  React  ·  TypeScript  ·  Supabase",
      x: 28,
      y: 60,
    },
    {
      index: "02",
      icon: "desktop",
      tag: "LOCAL-FIRST",
      title: "Desktop Software",
      line1: "Fast, local-first Windows and cross-platform desktop",
      line2: "applications engineered for reliable daily workflows.",
      stack: "Electron  ·  C# / .NET  ·  Python  ·  Native UI",
      x: 508,
      y: 60,
    },
    {
      index: "03",
      icon: "tooling",
      tag: "AUTOMATION",
      title: "Developer Tooling",
      line1: "Backup-safe CLI pipelines, IDE extensions, and custom",
      line2: "MCP servers that automate engineering workflows.",
      stack: "Node.js  ·  TypeScript  ·  MCP  ·  Git / CLI",
      x: 28,
      y: 210,
    },
    {
      index: "04",
      icon: "ai",
      tag: "INTELLIGENCE",
      title: "AI & Integrations",
      line1: "Multi-model API orchestration, structured agent tools,",
      line2: "and resilient service layers built for real usage.",
      stack: "LLM APIs  ·  REST  ·  GraphQL  ·  Automation",
      x: 508,
      y: 210,
    },
  ];

  const cardMarkup = cards
    .map((c) => {
      const cw = 464;
      const ch = 132;
      return `
  <g>
    <rect x="${c.x}" y="${c.y}" width="${cw}" height="${ch}" rx="12" fill="${t.surface}" stroke="${t.border}" stroke-width="1.1"/>
    <line x1="${c.x + 22}" y1="${c.y + 0.9}" x2="${c.x + 92}" y2="${c.y + 0.9}" stroke="${t.accent}" stroke-width="1.8" opacity="0.78"/>

    <!-- Icon & index -->
    <g transform="translate(${c.x + 24}, ${c.y + 20})">
      ${craftIcon(c.icon, t.accent)}
    </g>
    <text x="${c.x + 58}" y="${c.y + 33}" font-size="19" font-weight="700" letter-spacing="-0.015em" fill="${t.text}">${esc(c.title)}</text>
    <text x="${c.x + cw - 24}" y="${c.y + 32}" text-anchor="end" class="mono" font-size="9.2" font-weight="600" letter-spacing="0.11em" fill="${t.accent}">${esc(c.index)} <tspan fill="${t.textMuted}">/ ${esc(c.tag)}</tspan></text>

    <!-- Description -->
    <text x="${c.x + 24}" y="${c.y + 62}" font-size="13" fill="${t.textSec}">
      <tspan x="${c.x + 24}" dy="0">${esc(c.line1)}</tspan>
      <tspan x="${c.x + 24}" dy="19">${esc(c.line2)}</tspan>
    </text>

    <!-- Divider & stack -->
    <line x1="${c.x + 24}" y1="${c.y + 98}" x2="${c.x + cw - 24}" y2="${c.y + 98}" stroke="${t.border}" stroke-width="1"/>
    <text x="${c.x + 24}" y="${c.y + 118}" class="mono" font-size="10.2" letter-spacing="0.03em" fill="${t.textMuted}">${esc(c.stack)}</text>
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "What I Build — Core Engineering Disciplines")}
  <defs>
    <linearGradient id="craft-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${t.bgTop}"/>
      <stop offset="100%" stop-color="${t.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#craft-bg)" stroke="${t.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.14em" fill="${t.accent}">02 / WHAT I BUILD</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${t.textMuted}">CORE ENGINEERING DISCIPLINES</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${t.border}" stroke-width="1"/>

  ${cardMarkup}
</svg>
`;
}

function renderTelemetry(t, metrics) {
  const W = 1000;
  const H = 250;

  const tiles = [
    { label: "REPOSITORIES", value: String(metrics.repoCount).padStart(2, "0"), sub: "Private & Public", x: 28, y: 60 },
    { label: "CONTRIBUTIONS", value: `${metrics.totalContributions}+`, sub: "Last 12 Months", x: 234, y: 60 },
    { label: "DISCIPLINES", value: "04", sub: "Web · Desk · CLI · AI", x: 28, y: 150 },
    { label: "MEMBER SINCE", value: metrics.createdYear, sub: "Istanbul, UTC+3", x: 234, y: 150 },
  ];

  const tileMarkup = tiles
    .map(
      (tile) => `
  <g>
    <rect x="${tile.x}" y="${tile.y}" width="192" height="76" rx="12" fill="${t.surface}" stroke="${t.border}" stroke-width="1.1"/>
    <text x="${tile.x + 18}" y="${tile.y + 21}" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${t.textMuted}">${esc(tile.label)}</text>
    <text x="${tile.x + 18}" y="${tile.y + 50}" font-size="28" font-weight="700" letter-spacing="-0.02em" fill="${t.text}">${esc(tile.value)}</text>
    <text x="${tile.x + 18}" y="${tile.y + 66}" class="mono" font-size="8.8" letter-spacing="0.04em" fill="${t.textSec}">${esc(tile.sub)}</text>
  </g>`,
    )
    .join("");

  // Language distribution bar
  const langs = metrics.languages.length > 0 ? metrics.languages : FALLBACK_METRICS.languages;
  const totalLangRepos = langs.reduce((sum, l) => sum + l.count, 0) || 1;
  const panelX = 442;
  const panelW = 530;
  const barX = 464;
  const barY = 89;
  const barW = 486;
  const barH = 10;
  const gap = 3;
  const usableW = barW - gap * Math.max(0, langs.length - 1);

  let cursorX = barX;
  const barSegments = langs
    .map((l, idx) => {
      const isLast = idx === langs.length - 1;
      const segW = isLast
        ? Math.max(8, barX + barW - cursorX)
        : Math.max(10, Math.round((l.count / totalLangRepos) * usableW));
      const color = t.langs[l.name] || t.langs.Other;
      const el = `<rect x="${cursorX}" y="${barY}" width="${segW}" height="${barH}" rx="3" fill="${color}"/>`;
      cursorX += segW + gap;
      return el;
    })
    .join("");

  const approxItemW = langs.map((l) => {
    const pct = Math.round((l.count / totalLangRepos) * 100);
    return 12 + `${l.name} ${pct}%`.length * 5.75;
  });
  const totalItemsW = approxItemW.reduce((sum, w) => sum + w, 0);
  const legendGap = langs.length > 1 ? Math.max(12, (barW - totalItemsW) / (langs.length - 1)) : 0;
  let legendX = barX;
  const legendMarkup = langs
    .map((l, idx) => {
      const color = t.langs[l.name] || t.langs.Other;
      const pct = Math.round((l.count / totalLangRepos) * 100);
      const lx = Math.round(legendX);
      legendX += approxItemW[idx] + legendGap;
      return `
    <g>
      <rect x="${lx}" y="113" width="8" height="8" rx="2" fill="${color}"/>
      <text x="${lx + 12}" y="120.2" class="mono" font-size="9.4" fill="${t.textSec}">${esc(l.name)} <tspan fill="${t.textMuted}">${pct}%</tspan></text>
    </g>`;
    })
    .join("");

  // 52-week activity pulse
  const weeks = metrics.weeklyCounts;
  const maxWeek = Math.max(1, ...weeks);
  const activeWeeks = weeks.filter((v) => v > 0).length;
  const rawMax = Math.max(...weeks);
  const pulseX = 464;
  const pulseBottom = 213;
  const pulseMaxH = 31;
  const step = barW / 52;
  const pBarW = Math.max(4.4, step - 3);

  const pulseBars = weeks
    .map((count, i) => {
      const x = (pulseX + i * step).toFixed(1);
      if (count === 0) {
        return `<rect x="${x}" y="${pulseBottom - 3.5}" width="${pBarW.toFixed(1)}" height="3.5" rx="1.2" fill="${t.barEmpty}"/>`;
      }
      const h = Math.max(7, Math.round((count / maxWeek) * pulseMaxH));
      const opacity = (0.52 + 0.48 * (count / maxWeek)).toFixed(2);
      return `<rect x="${x}" y="${pulseBottom - h}" width="${pBarW.toFixed(1)}" height="${h}" rx="1.4" fill="${t.accent}" opacity="${opacity}"/>`;
    })
    .join("");

  return `${svgHeader(W, H, "Live GitHub Telemetry and Language Distribution")}
  <defs>
    <linearGradient id="tel-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${t.bgTop}"/>
      <stop offset="100%" stop-color="${t.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#tel-bg)" stroke="${t.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.14em" fill="${t.accent}">03 / LIVE TELEMETRY</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.10em" fill="${t.textMuted}">GITHUB GRAPHQL SYNC · ${esc(metrics.syncedAt)}</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${t.border}" stroke-width="1"/>

  ${tileMarkup}

  <!-- Language distribution panel -->
  <rect x="${panelX}" y="60" width="${panelW}" height="76" rx="12" fill="${t.surface}" stroke="${t.border}" stroke-width="1.1"/>
  <text x="${barX}" y="79" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${t.textMuted}">LANGUAGE DISTRIBUTION</text>
  <text x="${barX + barW}" y="79" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.08em" fill="${t.textMuted}">${totalLangRepos} CODED REPOS</text>
  ${barSegments}
  ${legendMarkup}

  <!-- 52-week activity pulse panel -->
  <rect x="${panelX}" y="150" width="${panelW}" height="76" rx="12" fill="${t.surface}" stroke="${t.border}" stroke-width="1.1"/>
  <text x="${barX}" y="169" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${t.textMuted}">52-WEEK ACTIVITY PULSE</text>
  <text x="${barX + barW}" y="169" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.08em" fill="${t.textMuted}">PEAK ${rawMax}/WK · ${activeWeeks} ACTIVE WKS</text>
  ${pulseBars}
</svg>
`;
}

function renderStack(t) {
  const W = 1000;
  const H = 248;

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
      title: "DESKTOP & NATIVE",
      items: ["Electron", "C# / .NET", "Windows Tooling", "Unity Plugins", "PowerShell"],
    },
    {
      index: "04",
      title: "AUTOMATION & AI",
      items: ["MCP Servers", "VS Code Extensions", "Git & GitHub CLI", "LLM API Integration", "GitHub Actions"],
    },
  ];

  const colW = 236;
  const startX = 28;

  const colsMarkup = columns
    .map((col, i) => {
      const x = startX + i * colW;
      const divider =
        i > 0
          ? `<line x1="${x}" y1="62" x2="${x}" y2="222" stroke="${t.border}" stroke-width="1"/>`
          : "";
      const pad = i === 0 ? 0 : 22;
      const tx = x + pad;
      const itemsMarkup = col.items
        .map(
          (item, j) => `
      <rect x="${tx}" y="${107 + j * 25}" width="4.5" height="4.5" rx="1" fill="${t.accent}" opacity="0.88"/>
      <text x="${tx + 14}" y="${112.5 + j * 25}" font-size="13.4" font-weight="400" fill="${t.textSec}">${esc(item)}</text>`,
        )
        .join("");

      return `
  <g>
    ${divider}
    <text x="${tx}" y="75" class="mono" font-size="10.2" font-weight="700" letter-spacing="0.11em" fill="${t.accent}">${esc(col.index)} <tspan fill="${t.text}">${esc(col.title)}</tspan></text>
    <line x1="${tx}" y1="86" x2="${tx + 28}" y2="86" stroke="${t.accent}" stroke-width="1.6" opacity="0.72"/>
    ${itemsMarkup}
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "Architecture and Technology Stack")}
  <defs>
    <linearGradient id="stack-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${t.bgTop}"/>
      <stop offset="100%" stop-color="${t.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#stack-bg)" stroke="${t.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.14em" fill="${t.accent}">04 / ARCHITECTURE &amp; STACK</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${t.textMuted}">DAILY DRIVERS BY LAYER</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${t.border}" stroke-width="1"/>

  ${colsMarkup}
</svg>
`;
}

function renderShowcaseBanner(t, jpgPath) {
  const W = 1000;
  const H = 340;
  const buf = fs.readFileSync(jpgPath);
  const dataUri = `data:image/jpeg;base64,${buf.toString("base64")}`;
  return `${svgHeader(W, H, "Minimalist architectural visual showcase")}
  <defs>
    <clipPath id="banner-clip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <linearGradient id="banner-edge-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="0"/>
      <stop offset="30%" stop-color="${t.accent}" stop-opacity="0.7"/>
      <stop offset="70%" stop-color="${t.accent}" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#banner-clip)">
    <image href="${dataUri}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>
    <rect x="0" y="0" width="${W}" height="1.5" fill="url(#banner-edge-top)"/>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${t.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, t.accent, 12, 9, 0.62)}
</svg>
`;
}

function renderFooter(t, metrics) {
  const W = 1000;
  const H = 74;

  return `${svgHeader(W, H, "XXXKILICXXX Profile Footer")}
  <defs>
    <linearGradient id="foot-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${t.bgTop}"/>
      <stop offset="100%" stop-color="${t.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="url(#foot-bg)" stroke="${t.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, t.accent, 10, 7, 0.55)}

  <text x="32" y="32" class="mono" font-size="10.6" font-weight="700" letter-spacing="0.12em" fill="${t.text}">${esc(metrics.login)}  ·  ISTANBUL, TÜRKİYE</text>
  <text x="${W - 32}" y="32" text-anchor="end" class="mono" font-size="10.4" font-weight="600" letter-spacing="0.10em" fill="${t.accent}">THANKS FOR VISITING  ·  @${esc(metrics.login)}</text>

  <text x="32" y="51" class="mono" font-size="8.8" letter-spacing="0.13em" fill="${t.textMuted}">CUSTOM VECTOR &amp; VISUAL DOSSIER  ·  ZERO THIRD-PARTY STAT PROXIES</text>
  <text x="${W - 32}" y="51" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.11em" fill="${t.textMuted}">SYNCED ${esc(metrics.syncedAt)}</text>
</svg>
`;
}

async function main() {
  const metrics = await fetchMetrics();
  const avatarDataUri = await fetchAvatarDataUri(metrics.avatarUrl);
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const outputs = [
    ["nav-en-active-dark.svg", renderNavPill(THEMES.dark, "ENGLISH", true)],
    ["nav-en-active-light.svg", renderNavPill(THEMES.light, "ENGLISH", true)],
    ["nav-en-idle-dark.svg", renderNavPill(THEMES.dark, "ENGLISH", false)],
    ["nav-en-idle-light.svg", renderNavPill(THEMES.light, "ENGLISH", false)],
    ["nav-tr-active-dark.svg", renderNavPill(THEMES.dark, "TÜRKÇE", true)],
    ["nav-tr-active-light.svg", renderNavPill(THEMES.light, "TÜRKÇE", true)],
    ["nav-tr-idle-dark.svg", renderNavPill(THEMES.dark, "TÜRKÇE", false)],
    ["nav-tr-idle-light.svg", renderNavPill(THEMES.light, "TÜRKÇE", false)],
    ["hero-dark.svg", renderHero(THEMES.dark, metrics, avatarDataUri)],
    ["hero-light.svg", renderHero(THEMES.light, metrics, avatarDataUri)],
    ["craft-dark.svg", renderCraft(THEMES.dark)],
    ["craft-light.svg", renderCraft(THEMES.light)],
    ["telemetry-dark.svg", renderTelemetry(THEMES.dark, metrics)],
    ["telemetry-light.svg", renderTelemetry(THEMES.light, metrics)],
    ["stack-dark.svg", renderStack(THEMES.dark)],
    ["stack-light.svg", renderStack(THEMES.light)],
    ["footer-dark.svg", renderFooter(THEMES.dark, metrics)],
    ["footer-light.svg", renderFooter(THEMES.light, metrics)],
  ];

  const darkBannerJpg = path.join(ASSETS_DIR, "banner-dark.jpg");
  const lightBannerJpg = path.join(ASSETS_DIR, "banner-light.jpg");
  if (fs.existsSync(darkBannerJpg)) {
    outputs.push(["banner-dark.svg", renderShowcaseBanner(THEMES.dark, darkBannerJpg)]);
  }
  if (fs.existsSync(lightBannerJpg)) {
    outputs.push(["banner-light.svg", renderShowcaseBanner(THEMES.light, lightBannerJpg)]);
  }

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
