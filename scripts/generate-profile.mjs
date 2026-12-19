import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");

const USERNAME = "XXXKILICXXX";
const AVATAR_URL = "https://avatars.githubusercontent.com/u/132832458?v=4&s=256";
const CODING_SINCE = "2022";
const TODAY = new Date().toISOString().slice(0, 10);

const FALLBACK_METRICS = {
  login: USERNAME,
  avatarUrl: AVATAR_URL,
  repoCount: 10,
  totalContributions: 24,
  languages: [
    { name: "TypeScript", bytes: 731570, pct: 59.9 },
    { name: "JavaScript", bytes: 163071, pct: 13.4 },
    { name: "HTML / CSS", bytes: 150861, pct: 12.4 },
    { name: "C#", bytes: 109379, pct: 9.0 },
    { name: "Python", bytes: 57830, pct: 4.7 },
  ],
  languageTotalCount: 8,
  weeklyCounts: Array.from({ length: 52 }, (_, i) => (i >= 46 ? [2, 1, 5, 3, 11, 4][i - 46] : 0)),
  syncedAt: TODAY,
};

const GRAPHQL_QUERY = `
query {
  viewer {
    login
    avatarUrl(size: 256)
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
        name
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges {
            size
            node {
              name
            }
          }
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

  const login = viewer.login || USERNAME;
  const repoCount = Number(viewer.repositories?.totalCount ?? 0);
  const calendar = viewer.contributionsCollection?.contributionCalendar;
  const totalContributions = Number(calendar?.totalContributions ?? 0);

  const rawLangBytes = new Map();
  const groupedBytes = new Map();

  for (const repo of viewer.repositories?.nodes ?? []) {
    if (repo?.name && repo.name.toLowerCase() === login.toLowerCase()) continue;
    for (const edge of repo?.languages?.edges ?? []) {
      const name = edge?.node?.name;
      const size = Number(edge?.size ?? 0);
      if (!name || size <= 0) continue;
      rawLangBytes.set(name, (rawLangBytes.get(name) ?? 0) + size);
      const groupName = name === "HTML" || name === "CSS" ? "HTML / CSS" : name;
      groupedBytes.set(groupName, (groupedBytes.get(groupName) ?? 0) + size);
    }
  }

  const totalBytes = [...groupedBytes.values()].reduce((s, n) => s + n, 0) || 1;
  const languages = [...groupedBytes.entries()]
    .map(([name, bytes]) => ({
      name,
      bytes,
      pct: Math.round((bytes / totalBytes) * 1000) / 10,
    }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
    .slice(0, 5);

  const rawWeeks = (calendar?.weeks ?? []).map((w) =>
    (w.contributionDays ?? []).reduce((sum, d) => sum + Number(d?.contributionCount ?? 0), 0),
  );
  const weeklyCounts = rawWeeks.slice(-52);
  while (weeklyCounts.length < 52) {
    weeklyCounts.unshift(0);
  }

  return {
    login,
    avatarUrl: viewer.avatarUrl || AVATAR_URL,
    repoCount,
    totalContributions,
    languages: languages.length > 0 ? languages : FALLBACK_METRICS.languages,
    languageTotalCount: rawLangBytes.size || FALLBACK_METRICS.languageTotalCount,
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
    console.log(
      `[telemetry] Loaded live GraphQL metrics via gh CLI (${parsed.repoCount} repos, ${parsed.totalContributions} contribs, ${parsed.languageTotalCount} langs).`,
    );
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
      console.log(
        `[telemetry] Loaded live GraphQL metrics via GITHUB_TOKEN (${parsed.repoCount} repos, ${parsed.totalContributions} contribs).`,
      );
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

const T = {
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
  accentDeep: "#B3842B",
  accentSoft: "rgba(224,180,90,0.14)",
  accentBorder: "rgba(224,180,90,0.52)",
  medallionBg: "rgba(12,16,24,0.88)",
  live: "#22C55E",
  barEmpty: "#1E2736",
  gridLine: "#232E40",
  langs: {
    TypeScript: "#E0B45A",
    JavaScript: "#7FB0E3",
    "HTML / CSS": "#D9826C",
    "C#": "#A896DB",
    Python: "#5EC49D",
    HTML: "#D9826C",
    CSS: "#68AFC9",
    PowerShell: "#7D96B8",
    Shell: "#9AA8B8",
    Go: "#67C2D9",
    Rust: "#D4886A",
    Java: "#C89566",
    Other: "#6E7C8F",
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

function cornerTicks(w, h, color, inset = 12, len = 9, opacity = 0.72) {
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

function svgHeader(w, h, label) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <style>
    text { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
  </style>`;
}

function renderDockTile(idx, label) {
  const W = 236;
  const H = 40;
  return `${svgHeader(W, H, label)}
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="9" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <line x1="14" y1="0.9" x2="48" y2="0.9" stroke="${T.accent}" stroke-width="1.6" opacity="0.78"/>
  <text x="16" y="24" class="mono" font-size="9.5" font-weight="700" letter-spacing="0.08em" fill="${T.accent}">${esc(idx)}</text>
  <line x1="38" y1="13" x2="38" y2="27" stroke="${T.borderStrong}" stroke-width="1"/>
  <text x="49" y="23.8" class="mono" font-size="9.2" font-weight="600" letter-spacing="0.07em" fill="${T.textSec}">${esc(label)}</text>
</svg>
`;
}

function renderHero(metrics, avatarDataUri) {
  const W = 1000;
  const H = 326;
  const cx = 834;
  const cy = 148;
  const rAvatar = 62;

  const avatarInner = avatarDataUri
    ? `<image href="${avatarDataUri}" x="${cx - rAvatar}" y="${cy - rAvatar}" width="${rAvatar * 2}" height="${rAvatar * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatar-clip)"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${rAvatar}" fill="${T.surface}" clip-path="url(#avatar-clip)"/>
       <circle cx="${cx + 10}" cy="${cy - 8}" r="36" fill="${T.accent}" opacity="0.22" clip-path="url(#avatar-clip)"/>
       <circle cx="${cx - 4}" cy="${cy - 10}" r="34" fill="${T.bg}" clip-path="url(#avatar-clip)"/>`;

  return `${svgHeader(W, H, "Welcome to XXXKILICXXX's GitHub Profile")}
  <defs>
    <clipPath id="hero-clip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <clipPath id="avatar-clip">
      <circle cx="${cx}" cy="${cy}" r="${rAvatar}"/>
    </clipPath>
    <pattern id="hero-dots" width="26" height="26" patternUnits="userSpaceOnUse">
      <circle cx="13" cy="13" r="1.0" fill="${T.dot}"/>
    </pattern>
    <linearGradient id="hero-bg-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="hero-top-accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0"/>
      <stop offset="25%" stop-color="${T.accent}" stop-opacity="0.72"/>
      <stop offset="75%" stop-color="${T.accent}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hero-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hero-title-grad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#CBD5E1"/>
    </linearGradient>
    <radialGradient id="avatar-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0.30"/>
      <stop offset="58%" stop-color="${T.accent}" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="left-ambient" cx="20%" cy="40%" r="50%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0.07"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g clip-path="url(#hero-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-bg-grad)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-dots)" opacity="0.8"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#left-ambient)"/>

    <!-- Top accent + sweeping SMIL light sheen -->
    <rect x="0" y="0" width="${W}" height="1.8" fill="url(#hero-top-accent)"/>
    <rect x="-260" y="0" width="240" height="2.4" fill="url(#hero-sheen)">
      <animate attributeName="x" values="-260;1060" dur="5.2s" repeatCount="indefinite"/>
    </rect>

    <!-- Breathing ambient glow behind avatar -->
    <circle cx="${cx}" cy="${cy}" r="118" fill="url(#avatar-glow)">
      <animate attributeName="opacity" values="0.65;1;0.65" dur="4s" repeatCount="indefinite"/>
    </circle>

    <!-- Top status bar -->
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${T.border}" stroke-width="1"/>
    <circle cx="38" cy="23" r="3.4" fill="${T.live}" opacity="0.85">
      <animate attributeName="r" values="3.4;11;3.4" dur="2.2s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0.85;0;0.85" dur="2.2s" repeatCount="indefinite"/>
    </circle>
    <circle cx="38" cy="23" r="3.4" fill="${T.live}"/>
    <text x="53" y="26.5" class="mono" font-size="10.2" font-weight="600" letter-spacing="0.12em" fill="${T.text}">WELCOME TO MY PROFILE</text>
    <text x="238" y="26.5" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${T.textMuted}">·  TURKEY · UTC+3</text>
    <text x="${W - 38}" y="26.5" text-anchor="end" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${T.textMuted}">ONLINE // ${esc(metrics.syncedAt.slice(0, 4))}  ·  @${esc(metrics.login)}</text>

    <!-- Primary identity block -->
    <line x1="42" y1="88" x2="66" y2="88" stroke="${T.accent}" stroke-width="1.8"/>
    <text x="77" y="92" class="mono" font-size="10.4" font-weight="600" letter-spacing="0.12em" fill="${T.accent}">01 / AI-AUGMENTED SOFTWARE DEVELOPER &amp; BUILDER</text>

    <text x="42" y="152" font-size="52" font-weight="800" letter-spacing="-0.02em" fill="url(#hero-title-grad)">${esc(metrics.login)}</text>

    <rect x="42" y="170" width="58" height="2.6" rx="1.3" fill="${T.accent}"/>

    <text x="42" y="204" font-size="15.0" font-weight="500" fill="${T.textSec}">Building full-stack web platforms, desktop systems, and AI-powered tooling.</text>
    <text x="42" y="229" font-size="13.2" font-weight="400" fill="${T.textMuted}">Coding since ${CODING_SINCE} from Turkey — pairing clean architecture with modern AI workflows.</text>

    <!-- Right-side SMIL-animated orbital frame with REAL GitHub profile avatar -->
    <g>
      <circle cx="${cx}" cy="${cy}" r="85" fill="none" stroke="${T.borderStrong}" stroke-width="1.2" stroke-dasharray="3 8">
        <animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="24s" repeatCount="indefinite"/>
      </circle>
      <circle cx="${cx}" cy="${cy}" r="73" fill="none" stroke="${T.border}" stroke-width="1"/>
      <g>
        <path d="M${(cx - 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)} A73 73 0 0 1 ${(cx + 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)}" fill="none" stroke="${T.accent}" stroke-width="2" stroke-linecap="round" opacity="0.92"/>
        <path d="M${(cx + 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)} A73 73 0 0 1 ${(cx - 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)}" fill="none" stroke="${T.accent}" stroke-width="1.6" stroke-linecap="round" opacity="0.56"/>
        <animateTransform attributeName="transform" type="rotate" from="360 ${cx} ${cy}" to="0 ${cx} ${cy}" dur="15s" repeatCount="indefinite"/>
      </g>
      <line x1="${cx}" y1="${cy - 79}" x2="${cx}" y2="${cy - 67}" stroke="${T.accent}" stroke-width="1.4"/>
      <line x1="${cx}" y1="${cy + 67}" x2="${cx}" y2="${cy + 79}" stroke="${T.accent}" stroke-width="1.4"/>
      <line x1="${cx - 79}" y1="${cy}" x2="${cx - 67}" y2="${cy}" stroke="${T.accent}" stroke-width="1.4"/>
      <line x1="${cx + 67}" y1="${cy}" x2="${cx + 79}" y2="${cy}" stroke="${T.accent}" stroke-width="1.4"/>

      <circle cx="${cx}" cy="${cy}" r="${rAvatar + 2}" fill="${T.surface}"/>
      ${avatarInner}
      <circle cx="${cx}" cy="${cy}" r="${rAvatar}" fill="none" stroke="${T.accentBorder}" stroke-width="1.8"/>

      <text x="${cx}" y="246" text-anchor="middle" class="mono" font-size="9.5" font-weight="600" letter-spacing="0.16em" fill="${T.textMuted}">@${esc(metrics.login)}</text>
    </g>

    <!-- Bottom metadata bar -->
    <rect x="0" y="266" width="${W}" height="60" fill="${T.surfaceAlt}" opacity="0.72"/>
    <line x1="0" y1="266" x2="${W}" y2="266" stroke="${T.border}" stroke-width="1"/>
    <line x1="250" y1="266" x2="250" y2="${H}" stroke="${T.border}" stroke-width="1"/>
    <line x1="500" y1="266" x2="500" y2="${H}" stroke="${T.border}" stroke-width="1"/>
    <line x1="750" y1="266" x2="750" y2="${H}" stroke="${T.border}" stroke-width="1"/>

    <text x="42" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">HANDLE</text>
    <text x="42" y="309" font-size="13.5" font-weight="600" fill="${T.text}">@${esc(metrics.login)}</text>

    <text x="276" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">LOCATION</text>
    <text x="276" y="309" font-size="13.5" font-weight="600" fill="${T.text}">Turkey</text>

    <text x="526" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">EXPERIENCE</text>
    <text x="526" y="309" font-size="13.5" font-weight="600" fill="${T.text}">Since ${CODING_SINCE}</text>

    <text x="776" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">STATUS</text>
    <circle cx="781" cy="304.5" r="3.4" fill="${T.live}"/>
    <text x="793" y="309" font-size="13.5" font-weight="600" fill="${T.text}">Building &amp; Exploring</text>
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${T.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, T.accent, 12, 9, 0.72)}
</svg>
`;
}

function medallionIcon(type, cx, cy, color) {
  switch (type) {
    case "web":
      return `
        <path d="M${cx - 5} ${cy - 4.5} L${cx - 9.5} ${cy} L${cx - 5} ${cy + 4.5} M${cx + 5} ${cy - 4.5} L${cx + 9.5} ${cy} L${cx + 5} ${cy + 4.5}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="${cx + 1.8}" y1="${cy - 6.5}" x2="${cx - 1.8}" y2="${cy + 6.5}" stroke="${color}" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>`;
    case "systems":
      return `
        <rect x="${cx - 6.5}" y="${cy - 6.5}" width="13" height="13" rx="2.5" fill="none" stroke="${color}" stroke-width="1.6"/>
        <rect x="${cx - 2.8}" y="${cy - 2.8}" width="5.6" height="5.6" rx="1" fill="${color}" opacity="0.75"/>
        <line x1="${cx - 3}" y1="${cy - 9.5}" x2="${cx - 3}" y2="${cy - 6.5}" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="${cx + 3}" y1="${cy - 9.5}" x2="${cx + 3}" y2="${cy - 6.5}" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="${cx - 3}" y1="${cy + 6.5}" x2="${cx - 3}" y2="${cy + 9.5}" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="${cx + 3}" y1="${cy + 6.5}" x2="${cx + 3}" y2="${cy + 9.5}" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>`;
    case "ai":
    default:
      return `
        <circle cx="${cx}" cy="${cy}" r="3.2" fill="none" stroke="${color}" stroke-width="1.6"/>
        <circle cx="${cx - 7.5}" cy="${cy - 5.5}" r="1.9" fill="${color}"/>
        <circle cx="${cx + 7.5}" cy="${cy - 5.5}" r="1.9" fill="${color}"/>
        <circle cx="${cx - 7.5}" cy="${cy + 5.5}" r="1.9" fill="${color}"/>
        <circle cx="${cx + 7.5}" cy="${cy + 5.5}" r="1.9" fill="${color}"/>
        <line x1="${cx - 6}" y1="${cy - 4.3}" x2="${cx - 2.6}" y2="${cy - 2}" stroke="${color}" stroke-width="1.2" opacity="0.8"/>
        <line x1="${cx + 6}" y1="${cy - 4.3}" x2="${cx + 2.6}" y2="${cy - 2}" stroke="${color}" stroke-width="1.2" opacity="0.8"/>
        <line x1="${cx - 6}" y1="${cy + 4.3}" x2="${cx - 2.6}" y2="${cy + 2}" stroke="${color}" stroke-width="1.2" opacity="0.8"/>
        <line x1="${cx + 6}" y1="${cy + 4.3}" x2="${cx + 2.6}" y2="${cy + 2}" stroke="${color}" stroke-width="1.2" opacity="0.8"/>`;
  }
}

function renderBanner(jpgPath, avatarDataUri) {
  const W = 1000;
  const H = 340;
  const buf = fs.readFileSync(jpgPath);
  const dataUri = `data:image/jpeg;base64,${buf.toString("base64")}`;

  // Crown medallion avatar (seated cleanly ON TOP of center tall cube's flat top face with contact shadow)
  const ccx = 498;
  const ccy = 102;
  const cr = 19;
  const crownInner = avatarDataUri
    ? `<image href="${avatarDataUri}" x="${ccx - 17}" y="${ccy - 17}" width="34" height="34" preserveAspectRatio="xMidYMid slice" clip-path="url(#crown-clip)"/>`
    : `<circle cx="${ccx}" cy="${ccy}" r="9" fill="${T.accent}" opacity="0.45"/>`;

  const sideMedallions = [
    { cx: 340, cy: 136, r: 15, ringR: 20, shadowY: 159, shadowRx: 16, shadowRy: 3.8, iconScale: 0.68, icon: "web", label: "WEB", labelY: 169.5, pillW: 44, pulseDur: "4.4s", rotFrom: 0, rotTo: 360, rotDur: "16s" },
    { cx: 602, cy: 178, r: 14.5, ringR: 19, shadowY: 200, shadowRx: 15, shadowRy: 3.5, iconScale: 0.64, icon: "ai", label: "AI · CLI", labelY: 210.5, pillW: 54, pulseDur: "3.8s", rotFrom: 0, rotTo: 360, rotDur: "13s" },
    { cx: 714, cy: 164, r: 15, ringR: 20, shadowY: 187, shadowRx: 16, shadowRy: 3.8, iconScale: 0.66, icon: "systems", label: "SYSTEMS", labelY: 197.5, pillW: 60, pulseDur: "4.8s", rotFrom: 360, rotTo: 0, rotDur: "15s" },
  ];

  const sideMarkup = sideMedallions
    .map(
      (m) => `
    <g>
      <ellipse cx="${m.cx}" cy="${m.shadowY}" rx="${m.shadowRx}" ry="${m.shadowRy}" fill="rgba(0,0,0,0.55)"/>
      <circle cx="${m.cx}" cy="${m.cy}" r="${m.ringR + 6}" fill="url(#medallion-glow)">
        <animate attributeName="opacity" values="0.45;0.95;0.45" dur="${m.pulseDur}" repeatCount="indefinite"/>
      </circle>
      <circle cx="${m.cx}" cy="${m.cy}" r="${m.ringR}" fill="none" stroke="${T.accent}" stroke-width="1.15" stroke-dasharray="2.5 5" opacity="0.82">
        <animateTransform attributeName="transform" type="rotate" from="${m.rotFrom} ${m.cx} ${m.cy}" to="${m.rotTo} ${m.cx} ${m.cy}" dur="${m.rotDur}" repeatCount="indefinite"/>
      </circle>
      <circle cx="${m.cx}" cy="${m.cy}" r="${m.r}" fill="${T.medallionBg}" stroke="${T.accentBorder}" stroke-width="1.35"/>
      <g transform="translate(${m.cx}, ${m.cy}) scale(${m.iconScale}) translate(${-m.cx}, ${-m.cy})">
        ${medallionIcon(m.icon, m.cx, m.cy, T.accentBright)}
      </g>
      <rect x="${m.cx - m.pillW / 2}" y="${m.labelY - 9.5}" width="${m.pillW}" height="13.5" rx="4" fill="rgba(10,14,22,0.92)" stroke="rgba(224,180,90,0.42)" stroke-width="0.9"/>
      <text x="${m.cx}" y="${m.labelY}" text-anchor="middle" class="mono" font-size="7.2" font-weight="700" letter-spacing="0.10em" fill="${T.text}">${esc(m.label)}</text>
    </g>`,
    )
    .join("");

  // 14 subtle rising golden light motes across the dark studio backdrop
  const motes = [
    { x: 142, y0: 270, y1: 215, r: 1.2, dur: "6.4s", begin: "0.0s" },
    { x: 196, y0: 210, y1: 158, r: 1.5, dur: "7.8s", begin: "1.3s" },
    { x: 254, y0: 150, y1: 102, r: 1.0, dur: "5.9s", begin: "2.6s" },
    { x: 298, y0: 245, y1: 195, r: 1.3, dur: "7.1s", begin: "0.8s" },
    { x: 382, y0: 132, y1: 82, r: 1.1, dur: "6.8s", begin: "3.2s" },
    { x: 428, y0: 84, y1: 38, r: 1.6, dur: "8.2s", begin: "1.9s" },
    { x: 472, y0: 102, y1: 50, r: 1.0, dur: "5.6s", begin: "4.1s" },
    { x: 544, y0: 96, y1: 44, r: 1.4, dur: "7.4s", begin: "0.5s" },
    { x: 618, y0: 120, y1: 68, r: 1.2, dur: "6.2s", begin: "2.8s" },
    { x: 662, y0: 158, y1: 108, r: 1.5, dur: "7.9s", begin: "1.1s" },
    { x: 742, y0: 222, y1: 168, r: 1.1, dur: "6.7s", begin: "3.7s" },
    { x: 794, y0: 175, y1: 124, r: 1.4, dur: "8.5s", begin: "0.3s" },
    { x: 836, y0: 258, y1: 205, r: 1.0, dur: "5.8s", begin: "4.9s" },
    { x: 874, y0: 142, y1: 94, r: 1.6, dur: "7.3s", begin: "2.1s" },
  ];

  const motesMarkup = motes
    .map(
      (m) => `
    <circle cx="${m.x}" cy="${m.y0}" r="${m.r}" fill="${T.accentBright}" opacity="0">
      <animate attributeName="cy" values="${m.y0};${m.y1}" dur="${m.dur}" begin="${m.begin}" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0;0.75;0" dur="${m.dur}" begin="${m.begin}" repeatCount="indefinite"/>
    </circle>`,
    )
    .join("");

  return `${svgHeader(W, H, "Stationary 3D architectural monolith showcase with atmospheric optical animations")}
  <defs>
    <clipPath id="banner-clip">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <clipPath id="crown-clip">
      <circle cx="${ccx}" cy="${ccy}" r="17"/>
    </clipPath>
    <radialGradient id="medallion-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="banner-edge-top" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0"/>
      <stop offset="30%" stop-color="${T.accent}" stop-opacity="0.72"/>
      <stop offset="70%" stop-color="${T.accent}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="banner-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="horizon-scan" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="banner-vignette" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0B0F16" stop-opacity="0.18"/>
      <stop offset="28%" stop-color="#0B0F16" stop-opacity="0"/>
      <stop offset="78%" stop-color="#0B0F16" stop-opacity="0"/>
      <stop offset="100%" stop-color="#0B0F16" stop-opacity="0.28"/>
    </linearGradient>
  </defs>

  <g clip-path="url(#banner-clip)">
    <!-- 100% stationary 3D monolith backdrop (ZERO drift) -->
    <image href="${dataUri}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>

    <!-- Eclipse corona traveling gold energy pulse -->
    <path d="M 386 155 A 118 118 0 0 1 614 155" fill="none" stroke="${T.accentBright}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="42 320" opacity="0.88">
      <animate attributeName="stroke-dashoffset" values="362;0" dur="5.5s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0.35;0.95;0.35" dur="5.5s" repeatCount="indefinite"/>
    </path>
    <path d="M 386 155 A 118 118 0 0 1 614 155" fill="none" stroke="${T.accent}" stroke-width="5" stroke-linecap="round" stroke-dasharray="42 320" opacity="0.20">
      <animate attributeName="stroke-dashoffset" values="362;0" dur="5.5s" repeatCount="indefinite"/>
    </path>

    <!-- Subtle optical horizon scan band -->
    <g>
      <rect x="0" y="-32" width="${W}" height="28" fill="url(#horizon-scan)"/>
      <line x1="0" y1="-18" x2="${W}" y2="-18" stroke="${T.accentBright}" stroke-width="0.9" opacity="0.16"/>
      <animateTransform attributeName="transform" type="translate" values="0 0; 0 382" dur="7.5s" repeatCount="indefinite"/>
    </g>

    <!-- Rising golden light motes -->
    ${motesMarkup}

    <!-- Locked circular medallions seated cleanly on top of each cube with contact shadow -->
    <g>
      <ellipse cx="${ccx}" cy="129" rx="20" ry="4.5" fill="rgba(0,0,0,0.58)"/>
      <circle cx="${ccx}" cy="${ccy}" r="31" fill="url(#medallion-glow)">
        <animate attributeName="opacity" values="0.55;1;0.55" dur="4s" repeatCount="indefinite"/>
      </circle>
      <circle cx="${ccx}" cy="${ccy}" r="24" fill="none" stroke="${T.accent}" stroke-width="1.25" stroke-dasharray="3 5.5" opacity="0.88">
        <animateTransform attributeName="transform" type="rotate" from="0 ${ccx} ${ccy}" to="360 ${ccx} ${ccy}" dur="14s" repeatCount="indefinite"/>
      </circle>
      <circle cx="${ccx}" cy="${ccy}" r="${cr}" fill="${T.medallionBg}" stroke="${T.accentBorder}" stroke-width="1.5"/>
      ${crownInner}
      <circle cx="${ccx}" cy="${ccy}" r="17" fill="none" stroke="${T.accentBright}" stroke-width="1.0" opacity="0.82"/>
      <rect x="475" y="132" width="46" height="13.5" rx="4" fill="rgba(10,14,22,0.92)" stroke="rgba(224,180,90,0.44)" stroke-width="0.9"/>
      <text x="${ccx}" y="141.5" text-anchor="middle" class="mono" font-size="7.2" font-weight="700" letter-spacing="0.11em" fill="${T.accentBright}">CORE</text>
    </g>

    ${sideMarkup}

    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#banner-vignette)"/>
    <rect x="0" y="0" width="${W}" height="1.8" fill="url(#banner-edge-top)"/>
    <rect x="-260" y="0" width="240" height="2.4" fill="url(#banner-sheen)">
      <animate attributeName="x" values="-260;1060" dur="6s" repeatCount="indefinite"/>
    </rect>
    <rect x="0" y="${H - 1.5}" width="${W}" height="1.5" fill="url(#banner-edge-top)" opacity="0.55"/>
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${T.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, T.accent, 12, 9, 0.65)}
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

function renderAbout() {
  const W = 1000;
  const H = 268;

  const specs = [
    { key: "AI WORKFLOW", val: "Agentic coding, multi-LLM APIs &amp; custom MCP tooling" },
    { key: "DEVELOPMENT", val: "End-to-end ownership from UI craft to backend systems" },
    { key: "PRIVATE WORK", val: "Most active builds live in private production repos" },
    { key: "FOCUS AREAS", val: "Clean architecture, speed, safety &amp; maintainable code" },
  ];

  const rowsMarkup = specs
    .map((s, idx) => {
      const y = 108 + idx * 36;
      const divider =
        idx < specs.length - 1
          ? `<line x1="520" y1="${y + 13}" x2="948" y2="${y + 13}" stroke="${T.border}" stroke-width="1"/>`
          : "";
      return `
    <g>
      <text x="520" y="${y}" class="mono" font-size="8.6" font-weight="700" letter-spacing="0.10em" fill="${T.accent}">${s.key}</text>
      <text x="626" y="${y}" font-size="12.0" font-weight="400" fill="${T.textSec}">${s.val}</text>
      ${divider}
    </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "About and AI-Augmented Development Workflow")}
  <defs>
    <clipPath id="about-clip"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/></clipPath>
    <linearGradient id="about-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="about-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#about-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#about-bg)"/>
    <rect x="-260" y="0" width="220" height="2" fill="url(#about-sheen)">
      <animate attributeName="x" values="-260;1060" dur="6.8s" repeatCount="indefinite"/>
    </rect>

    <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">02 / ABOUT &amp; AI WORKFLOW</text>
    <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${T.textMuted}">PROFILE BRIEF · SINCE ${CODING_SINCE}</text>
    <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

    <!-- Left Overview panel -->
    <rect x="28" y="60" width="452" height="188" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <line x1="50" y1="60.9" x2="122" y2="60.9" stroke="${T.accent}" stroke-width="1.8" opacity="0.82"/>
    <text x="52" y="84" class="mono" font-size="9.0" font-weight="700" letter-spacing="0.12em" fill="${T.accent}">OVERVIEW &amp; APPROACH</text>

    <text x="52" y="114" font-size="12.6" fill="${T.textSec}">
      <tspan x="52" dy="0">Independent software developer based in Turkey, building</tspan>
      <tspan x="52" dy="20">since ${CODING_SINCE} across web platforms, local-first desktop apps,</tspan>
      <tspan x="52" dy="20">and automated developer workflows from scratch.</tspan>
    </text>

    <text x="52" y="180" font-size="12.6" fill="${T.text}">
      <tspan x="52" dy="0">Actively integrates modern AI models and agentic coding</tspan>
      <tspan x="52" dy="20">workflows (LLMs, custom MCP servers, automation tools) to</tspan>
      <tspan x="52" dy="20">accelerate architecture, iteration, and shipping quality.</tspan>
    </text>

    <!-- Right Structured Spec panel -->
    <rect x="496" y="60" width="476" height="188" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <line x1="518" y1="60.9" x2="590" y2="60.9" stroke="${T.accent}" stroke-width="1.8" opacity="0.82"/>
    <text x="520" y="84" class="mono" font-size="9.0" font-weight="700" letter-spacing="0.12em" fill="${T.accent}">HOW I WORK</text>
    ${rowsMarkup}
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${T.border}" stroke-width="1.2"/>
</svg>
`;
}

function renderCraft() {
  const W = 1000;
  const H = 396;
  const cards = [
    {
      index: "01",
      icon: "web",
      tag: "FULL-STACK WEB",
      title: "Web Platforms",
      lines: [
        "End-to-end Next.js and React apps built with TypeScript,",
        "server-side auth, PostgreSQL/Supabase data layers, and",
        "responsive, high-contrast interfaces with fluid motion.",
      ],
      stack: "Next.js  ·  React  ·  TypeScript  ·  Supabase",
      x: 28,
      y: 60,
    },
    {
      index: "02",
      icon: "desktop",
      tag: "LOCAL-FIRST",
      title: "Desktop & Native Software",
      lines: [
        "Fast Windows and cross-platform desktop applications",
        "designed for reliable offline-capable daily workflows,",
        "clean local persistence, and lightweight performance.",
      ],
      stack: "Electron  ·  C# / .NET  ·  Python  ·  Rust",
      x: 508,
      y: 60,
    },
    {
      index: "03",
      icon: "tooling",
      tag: "AUTOMATION",
      title: "Developer Tooling & CLIs",
      lines: [
        "Backup-first Git workflows, safety-checked CLI engines,",
        "IDE extensions, and custom MCP panels that eliminate",
        "manual friction and protect sensitive configs.",
      ],
      stack: "Node.js  ·  TypeScript  ·  MCP  ·  Git / CLI",
      x: 28,
      y: 224,
    },
    {
      index: "04",
      icon: "ai",
      tag: "AI WORKFLOW",
      title: "AI-Assisted Systems & Agents",
      lines: [
        "Daily AI-augmented development paired with multi-model",
        "API orchestration, structured agent tooling, and custom",
        "automation pipelines built for real-world reliability.",
      ],
      stack: "LLM APIs  ·  Agents  ·  REST / GraphQL  ·  MCP",
      x: 508,
      y: 224,
    },
  ];

  const cardMarkup = cards
    .map(
      (c) => `
  <g>
    <rect x="${c.x}" y="${c.y}" width="464" height="148" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <line x1="${c.x + 22}" y1="${c.y + 0.9}" x2="${c.x + 92}" y2="${c.y + 0.9}" stroke="${T.accent}" stroke-width="1.8" opacity="0.82"/>
    <g transform="translate(${c.x + 24}, ${c.y + 20})">
      ${craftIcon(c.icon, T.accent)}
    </g>
    <text x="${c.x + 58}" y="${c.y + 33}" font-size="17.8" font-weight="700" letter-spacing="-0.015em" fill="${T.text}">${esc(c.title)}</text>
    <text x="${c.x + 440}" y="${c.y + 32}" text-anchor="end" class="mono" font-size="8.6" font-weight="600" letter-spacing="0.09em" fill="${T.accent}">${esc(c.index)} <tspan fill="${T.textMuted}">/ ${esc(c.tag)}</tspan></text>
    <text x="${c.x + 24}" y="${c.y + 62}" font-size="12.5" fill="${T.textSec}">
      <tspan x="${c.x + 24}" dy="0">${esc(c.lines[0])}</tspan>
      <tspan x="${c.x + 24}" dy="18.5">${esc(c.lines[1])}</tspan>
      <tspan x="${c.x + 24}" dy="18.5">${esc(c.lines[2])}</tspan>
    </text>
    <line x1="${c.x + 24}" y1="${c.y + 115}" x2="${c.x + 440}" y2="${c.y + 115}" stroke="${T.border}" stroke-width="1"/>
    <text x="${c.x + 24}" y="${c.y + 134}" class="mono" font-size="10.2" letter-spacing="0.03em" fill="${T.textMuted}">${esc(c.stack)}</text>
  </g>`,
    )
    .join("");

  return `${svgHeader(W, H, "What I Build — Core Development Areas")}
  <defs>
    <clipPath id="craft-clip"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/></clipPath>
    <linearGradient id="craft-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="craft-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#craft-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#craft-bg)"/>
    <rect x="-260" y="0" width="220" height="2" fill="url(#craft-sheen)">
      <animate attributeName="x" values="-260;1060" dur="7s" repeatCount="indefinite"/>
    </rect>
    <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">03 / WHAT I BUILD</text>
    <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${T.textMuted}">CORE DEVELOPMENT AREAS</text>
    <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>
    ${cardMarkup}
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${T.border}" stroke-width="1.2"/>
</svg>
`;
}

function renderTelemetry(metrics) {
  const W = 1000;
  const H = 320;

  const kpis = [
    { label: "REPOSITORIES", value: String(metrics.repoCount).padStart(2, "0"), sub: "Total Owned", x: 28 },
    { label: "CONTRIBUTIONS", value: `${metrics.totalContributions}+`, sub: "Last 12 Months", x: 268 },
    { label: "ACTIVE LANGUAGES", value: String(metrics.languageTotalCount).padStart(2, "0"), sub: "Byte-Weighted", x: 508 },
    { label: "CODING SINCE", value: CODING_SINCE, sub: "Turkey · UTC+3", x: 748 },
  ];

  const kpiMarkup = kpis
    .map(
      (k) => `
  <g>
    <rect x="${k.x}" y="60" width="224" height="76" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <text x="${k.x + 20}" y="81" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${T.textMuted}">${esc(k.label)}</text>
    <text x="${k.x + 20}" y="110" font-size="28" font-weight="700" letter-spacing="-0.02em" fill="${T.text}">${esc(k.value)}</text>
    <text x="${k.x + 20}" y="126" class="mono" font-size="8.8" letter-spacing="0.04em" fill="${T.textSec}">${esc(k.sub)}</text>
  </g>`,
    )
    .join("");

  const langs = metrics.languages.length > 0 ? metrics.languages : FALLBACK_METRICS.languages;
  const totalPct = langs.reduce((sum, l) => sum + l.pct, 0) || 1;
  const stackX = 48;
  const stackY = 180;
  const stackW = 424;
  const stackH = 9;
  const gap = 3;
  const usableW = stackW - gap * Math.max(0, langs.length - 1);

  let cursorX = stackX;
  const stackedSegments = langs
    .map((l, idx) => {
      const isLast = idx === langs.length - 1;
      const segW = isLast
        ? Math.max(6, stackX + stackW - cursorX)
        : Math.max(8, Math.round((l.pct / totalPct) * usableW));
      const color = T.langs[l.name] || T.langs.Other;
      const el = `<rect x="${cursorX}" y="${stackY}" width="${segW}" height="${stackH}" rx="2.5" fill="${color}"/>`;
      cursorX += segW + gap;
      return el;
    })
    .join("");

  const trackX = 156;
  const trackW = 260;
  const maxPct = Math.max(1, ...langs.map((l) => l.pct));
  const langRows = langs
    .map((l, idx) => {
      const rowY = 209 + idx * 20;
      const color = T.langs[l.name] || T.langs.Other;
      const fillW = Math.max(8, Math.round((l.pct / maxPct) * trackW));
      const pctText = `${l.pct.toFixed(1)}%`;
      return `
  <g>
    <rect x="48" y="${rowY - 7}" width="8" height="8" rx="2" fill="${color}"/>
    <text x="64" y="${rowY + 0.6}" font-size="11.2" font-weight="500" fill="${T.text}">${esc(l.name)}</text>
    <rect x="${trackX}" y="${rowY - 5.5}" width="${trackW}" height="6" rx="3" fill="${T.barEmpty}"/>
    <rect x="${trackX}" y="${rowY - 5.5}" width="${fillW}" height="6" rx="3" fill="${color}" opacity="0.95"/>
    <text x="472" y="${rowY + 0.6}" text-anchor="end" class="mono" font-size="10.2" font-weight="600" fill="${T.textSec}">${esc(pctText)}</text>
  </g>`;
    })
    .join("");

  const weeks = metrics.weeklyCounts;
  const maxWeek = Math.max(1, ...weeks);
  const rawMax = Math.max(...weeks);
  const activeWeeks = weeks.filter((v) => v > 0).length;
  const pulseX = 528;
  const pulseW = 424;
  const pulseBottom = 274;
  const pulseMaxH = 80;
  const step = pulseW / 52;
  const pBarW = Math.max(4.4, step - 2.9);

  let activeIdx = 0;
  const pulseBars = weeks
    .map((count, i) => {
      const x = (pulseX + i * step).toFixed(1);
      if (count === 0) {
        return `<rect x="${x}" y="${pulseBottom - 4}" width="${pBarW.toFixed(1)}" height="4" rx="1.2" fill="${T.barEmpty}"/>`;
      }
      const h = Math.max(10, Math.round((count / maxWeek) * pulseMaxH));
      const delay = (activeIdx * 0.35).toFixed(2);
      activeIdx += 1;
      return `<rect x="${x}" y="${pulseBottom - h}" width="${pBarW.toFixed(1)}" height="${h}" rx="1.6" fill="url(#pulse-bar-grad)" opacity="0.85">
        <animate attributeName="opacity" values="0.62;1;0.62" dur="3.2s" begin="${delay}s" repeatCount="indefinite"/>
      </rect>`;
    })
    .join("");

  return `${svgHeader(W, H, "Live GitHub Telemetry and Byte-Weighted Language Distribution")}
  <defs>
    <clipPath id="stack-bar-clip">
      <rect x="${stackX}" y="${stackY}" width="${stackW}" height="${stackH}" rx="4.5"/>
    </clipPath>
    <linearGradient id="tel-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="bar-shimmer" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="pulse-bar-grad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${T.accentBright}"/>
      <stop offset="100%" stop-color="${T.accentDeep}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#tel-bg)" stroke="${T.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">04 / LIVE TELEMETRY</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.10em" fill="${T.textMuted}">GITHUB GRAPHQL SYNC · ${esc(metrics.syncedAt)}</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

  ${kpiMarkup}

  <!-- Left panel: Byte-Weighted Language Distribution -->
  <rect x="28" y="150" width="464" height="152" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <text x="48" y="170" class="mono" font-size="8.8" font-weight="600" letter-spacing="0.12em" fill="${T.textMuted}">LANGUAGE DISTRIBUTION</text>
  <text x="472" y="170" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.10em" fill="${T.accent}">BYTE-WEIGHTED</text>
  <g clip-path="url(#stack-bar-clip)">
    ${stackedSegments}
    <rect x="${stackX - 110}" y="${stackY}" width="110" height="${stackH}" fill="url(#bar-shimmer)">
      <animate attributeName="x" values="${stackX - 110};${stackX + stackW + 20}" dur="4.8s" repeatCount="indefinite"/>
    </rect>
  </g>
  ${langRows}

  <!-- Right panel: 52-Week Activity Pulse -->
  <rect x="508" y="150" width="464" height="152" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <text x="528" y="170" class="mono" font-size="8.8" font-weight="600" letter-spacing="0.12em" fill="${T.textMuted}">52-WEEK ACTIVITY PULSE</text>
  <text x="952" y="170" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.08em" fill="${T.textSec}">PEAK ${rawMax}/WK · ${activeWeeks} ACTIVE</text>

  <line x1="528" y1="194" x2="952" y2="194" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>
  <line x1="528" y1="224" x2="952" y2="224" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>
  <line x1="528" y1="254" x2="952" y2="254" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>

  ${pulseBars}

  <text x="528" y="291" class="mono" font-size="8.2" letter-spacing="0.10em" fill="${T.textMuted}">52 WEEKS AGO</text>
  <text x="952" y="291" text-anchor="end" class="mono" font-size="8.2" letter-spacing="0.10em" fill="${T.textMuted}">TODAY</text>
</svg>
`;
}

function renderStack() {
  const W = 1000;
  const H = 254;
  const columns = [
    {
      index: "01",
      title: "LANGUAGES",
      items: ["TypeScript · JavaScript", "Rust · C / C++", "C# / .NET · Java", "Python · Go", "SQL · PowerShell"],
    },
    {
      index: "02",
      title: "WEB & INTERFACE",
      items: ["Next.js 15", "React 19", "Tailwind CSS", "Framer Motion", "REST / GraphQL"],
    },
    {
      index: "03",
      title: "SYSTEMS & DESKTOP",
      items: ["Node.js", "Electron", "PostgreSQL · Supabase", "Windows Tooling", "Unity Plugins"],
    },
    {
      index: "04",
      title: "TOOLING & AI",
      items: ["MCP Servers", "VS Code Extensions", "Git & GitHub CLI", "LLM API Integration", "GitHub Actions"],
    },
  ];

  const colW = 236;
  const startX = 28;

  const colsMarkup = columns
    .map((col, i) => {
      const x = startX + i * colW;
      const divider =
        i > 0 ? `<line x1="${x}" y1="62" x2="${x}" y2="226" stroke="${T.border}" stroke-width="1"/>` : "";
      const pad = i === 0 ? 0 : 22;
      const tx = x + pad;
      const itemsMarkup = col.items
        .map(
          (item, j) => `
      <rect x="${tx}" y="${108 + j * 25.5}" width="4.5" height="4.5" rx="1" fill="${T.accent}" opacity="0.88"/>
      <text x="${tx + 14}" y="${113.5 + j * 25.5}" font-size="13.0" font-weight="400" fill="${T.textSec}">${esc(item)}</text>`,
        )
        .join("");

      return `
  <g>
    ${divider}
    <text x="${tx}" y="76" class="mono" font-size="10.0" font-weight="700" letter-spacing="0.10em" fill="${T.accent}">${esc(col.index)} <tspan fill="${T.text}">${esc(col.title)}</tspan></text>
    <line x1="${tx}" y1="87" x2="${tx + 28}" y2="87" stroke="${T.accent}" stroke-width="1.6" opacity="0.72"/>
    ${itemsMarkup}
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, "Architecture and Technology Stack")}
  <defs>
    <linearGradient id="stack-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#stack-bg)" stroke="${T.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">05 / ARCHITECTURE &amp; STACK</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${T.textMuted}">LANGUAGES &amp; DEVELOPMENT LAYERS</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

  ${colsMarkup}
</svg>
`;
}

function renderFooter(metrics) {
  const W = 1000;
  const H = 74;

  return `${svgHeader(W, H, "XXXKILICXXX Profile Footer")}
  <defs>
    <clipPath id="foot-clip"><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14"/></clipPath>
    <linearGradient id="foot-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="foot-sheen" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accentBright}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${T.accentBright}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${T.accentBright}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#foot-clip)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#foot-bg)"/>
    <rect x="-240" y="0" width="220" height="2" fill="url(#foot-sheen)">
      <animate attributeName="x" values="-240;1040" dur="6.4s" repeatCount="indefinite"/>
    </rect>
    <text x="32" y="32" class="mono" font-size="10.6" font-weight="700" letter-spacing="0.12em" fill="${T.text}">${esc(metrics.login)}  ·  TURKEY</text>
    <text x="${W - 32}" y="32" text-anchor="end" class="mono" font-size="10.4" font-weight="600" letter-spacing="0.10em" fill="${T.accent}">BUILDING SINCE ${CODING_SINCE}  ·  @${esc(metrics.login)}</text>
    <text x="32" y="51" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${T.textMuted}">DARK ARCHITECTURAL DOSSIER  ·  LIVE GRAPHQL SYNC</text>
    <text x="${W - 32}" y="51" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.11em" fill="${T.textMuted}">SYNCED ${esc(metrics.syncedAt)}</text>
  </g>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="none" stroke="${T.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, T.accent, 10, 7, 0.55)}
</svg>
`;
}

async function main() {
  const metrics = await fetchMetrics();
  const avatarDataUri = await fetchAvatarDataUri(metrics.avatarUrl);
  const darkBannerJpg = path.join(ASSETS_DIR, "banner-dark.jpg");
  if (!fs.existsSync(darkBannerJpg)) {
    throw new Error(`Missing required banner image: ${darkBannerJpg}`);
  }

  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const outputs = [
    ["hero.svg", renderHero(metrics, avatarDataUri)],
    ["banner.svg", renderBanner(darkBannerJpg, avatarDataUri)],
    ["dock-01.svg", renderDockTile("02", "ABOUT & AI WORKFLOW ↓")],
    ["dock-02.svg", renderDockTile("03", "WHAT I BUILD ↓")],
    ["dock-03.svg", renderDockTile("04", "LIVE TELEMETRY ↓")],
    ["dock-04.svg", renderDockTile("05", "TECH STACK ↓")],
    ["about.svg", renderAbout()],
    ["craft.svg", renderCraft()],
    ["telemetry.svg", renderTelemetry(metrics)],
    ["stack.svg", renderStack()],
    ["footer.svg", renderFooter(metrics)],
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
