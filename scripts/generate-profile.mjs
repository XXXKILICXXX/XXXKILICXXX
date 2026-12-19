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
  const createdYear = viewer.createdAt ? String(viewer.createdAt).slice(0, 4) : "2023";
  const calendar = viewer.contributionsCollection?.contributionCalendar;
  const totalContributions = Number(calendar?.totalContributions ?? 0);

  // Byte-weighted languages across all owned repos (excluding profile README repo)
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
    createdYear,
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
  accentBorder: "rgba(224,180,90,0.48)",
  hudBg: "rgba(13,17,25,0.84)",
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

const COPY = {
  en: {
    heroAria: "Welcome to XXXKILICXXX's GitHub Profile",
    heroTopWelcome: "WELCOME TO MY PROFILE",
    heroLocationShort: "TURKEY · UTC+3",
    heroOnline: "ONLINE //",
    heroKicker: "01 / SOFTWARE ENGINEER & SYSTEMS BUILDER",
    heroSub1: "Building full-stack web platforms, desktop systems, and developer tooling.",
    heroSub2: "Welcome to my corner of GitHub — focused on clean architecture and craft.",
    heroMeta1Label: "HANDLE",
    heroMeta2Label: "LOCATION",
    heroMeta2Value: "Turkey",
    heroMeta3Label: "DISCIPLINE",
    heroMeta3Value: "Full-Stack & Systems",
    heroMeta4Label: "STATUS",
    heroMeta4Value: "Building & Exploring",
    bannerAria: "Animated 3D architectural monolith showcase with floating callouts",
    hud: [
      { id: "01", label: "01 · WEB PLATFORMS", ax: 332, ay: 152, cx: 40, cy: 76, w: 178 },
      { id: "02", label: "02 · CORE SYSTEMS", ax: 498, ay: 126, cx: 416, cy: 14, w: 168 },
      { id: "03", label: "03 · DESKTOP SYSTEMS", ax: 694, ay: 176, cx: 766, cy: 76, w: 194 },
      { id: "04", label: "04 · AI & AUTOMATION", ax: 616, ay: 252, cx: 766, cy: 288, w: 194 },
    ],
    dock: [
      { idx: "01", label: "CORE DISCIPLINES ↓" },
      { idx: "02", label: "LIVE TELEMETRY ↓" },
      { idx: "03", label: "TECH STACK ↓" },
      { idx: "04", label: "GITHUB REPOS ↗" },
    ],
    craftAria: "What I Build — Core Engineering Disciplines",
    craftLeft: "02 / WHAT I BUILD",
    craftRight: "CORE ENGINEERING DISCIPLINES",
    craftCards: [
      {
        index: "01",
        icon: "web",
        tag: "FULL-STACK WEB",
        title: "Web Platforms",
        line1: "Production full-stack interfaces, App Router backends,",
        line2: "authentication flows, and responsive motion systems.",
        stack: "Next.js  ·  React  ·  TypeScript  ·  Supabase",
      },
      {
        index: "02",
        icon: "desktop",
        tag: "LOCAL-FIRST",
        title: "Desktop Software",
        line1: "Fast, local-first Windows and cross-platform desktop",
        line2: "applications engineered for reliable daily workflows.",
        stack: "Electron  ·  C# / .NET  ·  Python  ·  Native UI",
      },
      {
        index: "03",
        icon: "tooling",
        tag: "AUTOMATION",
        title: "Developer Tooling",
        line1: "Backup-safe CLI pipelines, IDE extensions, and custom",
        line2: "MCP servers that automate engineering workflows.",
        stack: "Node.js  ·  TypeScript  ·  MCP  ·  Git / CLI",
      },
      {
        index: "04",
        icon: "ai",
        tag: "INTELLIGENCE",
        title: "AI & Integrations",
        line1: "Multi-model API orchestration, structured agent tools,",
        line2: "and resilient service layers built for real usage.",
        stack: "LLM APIs  ·  REST  ·  GraphQL  ·  Automation",
      },
    ],
    telAria: "Live GitHub Telemetry and Byte-Weighted Language Distribution",
    telLeft: "03 / LIVE TELEMETRY",
    telRightPrefix: "GITHUB GRAPHQL SYNC · ",
    telKpis: [
      { label: "REPOSITORIES", sub: "Total Owned" },
      { label: "CONTRIBUTIONS", sub: "Last 12 Months" },
      { label: "ACTIVE LANGUAGES", sub: "Byte-Weighted" },
      { label: "MEMBER SINCE", sub: "Turkey · UTC+3" },
    ],
    langTitle: "LANGUAGE DISTRIBUTION",
    langRight: "BYTE-WEIGHTED",
    pulseTitle: "52-WEEK ACTIVITY PULSE",
    pulsePeakPrefix: "PEAK ",
    pulseWeekUnit: "/WK",
    pulseActiveSuffix: " ACTIVE",
    pulseStart: "52 WEEKS AGO",
    pulseEnd: "TODAY",
    stackAria: "Architecture and Technology Stack",
    stackLeft: "04 / ARCHITECTURE & STACK",
    stackRight: "DAILY DRIVERS BY LAYER",
    stackCols: [
      { index: "01", title: "INTERFACE", items: ["TypeScript", "Next.js 15", "React 19", "Tailwind CSS", "Framer Motion"] },
      { index: "02", title: "BACKEND & DATA", items: ["Node.js", "Python", "PostgreSQL", "Supabase", "REST / GraphQL"] },
      { index: "03", title: "DESKTOP & NATIVE", items: ["Electron", "C# / .NET", "Windows Tooling", "Unity Plugins", "PowerShell"] },
      { index: "04", title: "AUTOMATION & AI", items: ["MCP Servers", "VS Code Extensions", "Git & GitHub CLI", "LLM API Integration", "GitHub Actions"] },
    ],
    footerAria: "XXXKILICXXX Profile Footer",
    footerLoc: "TURKEY",
    footerRight: "THANKS FOR VISITING",
    footerSub: "DARK ARCHITECTURAL DOSSIER  ·  LIVE GRAPHQL SYNC",
    footerSyncPrefix: "SYNCED ",
  },
  tr: {
    heroAria: "XXXKILICXXX GitHub Profiline Hoş Geldiniz",
    heroTopWelcome: "PROFİLİME HOŞ GELDİNİZ",
    heroLocationShort: "TÜRKİYE · UTC+3",
    heroOnline: "ÇEVRİMİÇİ //",
    heroKicker: "01 / YAZILIM MÜHENDİSİ & SİSTEM GELİŞTİRİCİ",
    heroSub1: "Tam yığın web platformları, masaüstü sistemler ve geliştirici araçları geliştiriyorum.",
    heroSub2: "GitHub profilime hoş geldiniz — temiz mimari, hız ve özenli yazılım işçiliği.",
    heroMeta1Label: "KULLANICI",
    heroMeta2Label: "KONUM",
    heroMeta2Value: "Türkiye",
    heroMeta3Label: "UZMANLIK",
    heroMeta3Value: "Full-Stack & Sistem",
    heroMeta4Label: "DURUM",
    heroMeta4Value: "Üretiyor & Keşfediyor",
    bannerAria: "Hareketli 3D mimari blok vitrini ve yüzen etiketler",
    hud: [
      { id: "01", label: "01 · WEB PLATFORMLARI", ax: 332, ay: 152, cx: 34, cy: 76, w: 196 },
      { id: "02", label: "02 · ANA MİMARİ", ax: 498, ay: 126, cx: 422, cy: 14, w: 156 },
      { id: "03", label: "03 · MASAÜSTÜ SİSTEMLER", ax: 694, ay: 176, cx: 754, cy: 76, w: 210 },
      { id: "04", label: "04 · OTOMASYON & AI", ax: 616, ay: 252, cx: 766, cy: 288, w: 196 },
    ],
    dock: [
      { idx: "01", label: "MÜHENDİSLİK ALANLARI ↓" },
      { idx: "02", label: "CANLI TELEMETRİ ↓" },
      { idx: "03", label: "TEKNOLOJİ YIĞINI ↓" },
      { idx: "04", label: "GITHUB DEPOLARI ↗" },
    ],
    craftAria: "Neler Geliştiriyorum — Temel Mühendislik Alanları",
    craftLeft: "02 / NELER GELİŞTİRİYORUM",
    craftRight: "TEMEL MÜHENDİSLİK ALANLARI",
    craftCards: [
      {
        index: "01",
        icon: "web",
        tag: "TAM YIĞIN WEB",
        title: "Web Platformları",
        line1: "Modern tam yığın arayüzler, App Router servisleri,",
        line2: "kimlik doğrulama akışları ve akıcı hareket sistemleri.",
        stack: "Next.js  ·  React  ·  TypeScript  ·  Supabase",
      },
      {
        index: "02",
        icon: "desktop",
        tag: "YEREL ÖNCELİKLİ",
        title: "Masaüstü Yazılımlar",
        line1: "Günlük operasyonlar için hızlı, kararlı ve yerel",
        line2: "öncelikli Windows masaüstü uygulamaları geliştiriyorum.",
        stack: "Electron  ·  C# / .NET  ·  Python  ·  Masaüstü UI",
      },
      {
        index: "03",
        icon: "tooling",
        tag: "OTOMASYON",
        title: "Geliştirici Araçları",
        line1: "Yedekleme güvenli CLI hatları, IDE eklentileri ve",
        line2: "iş akışlarını hızlandıran özel MCP sunucuları.",
        stack: "Node.js  ·  TypeScript  ·  MCP  ·  Git / CLI",
      },
      {
        index: "04",
        icon: "ai",
        tag: "YAPAY ZEKÂ",
        title: "Yapay Zekâ & Entegrasyonlar",
        line1: "Çoklu model API orkestrasyonu, yapılandırılmış ajan",
        line2: "araçları ve gerçek kullanıma uygun servis katmanları.",
        stack: "LLM API  ·  REST  ·  GraphQL  ·  Otomasyon",
      },
    ],
    telAria: "Canlı GitHub Telemetrisi ve Bayt Ağırlıklı Dil Dağılımı",
    telLeft: "03 / CANLI TELEMETRİ",
    telRightPrefix: "GITHUB GRAPHQL EŞİTLEME · ",
    telKpis: [
      { label: "DEPOLAR", sub: "Toplam Repo" },
      { label: "KATKILAR", sub: "Son 12 Ay" },
      { label: "AKTİF DİLLER", sub: "Bayt Ağırlıklı" },
      { label: "ÜYELİK", sub: "Türkiye · UTC+3" },
    ],
    langTitle: "DİL DAĞILIMI",
    langRight: "BAYT AĞIRLIKLI",
    pulseTitle: "52 HAFTALIK AKTİVİTE",
    pulsePeakPrefix: "ZİRVE ",
    pulseWeekUnit: "/HF",
    pulseActiveSuffix: " AKTİF",
    pulseStart: "52 HAFTA ÖNCE",
    pulseEnd: "BUGÜN",
    stackAria: "Mimari ve Teknoloji Yığını",
    stackLeft: "04 / MİMARİ & TEKNOLOJİ YIĞINI",
    stackRight: "KATMANLARA GÖRE ARAÇLAR",
    stackCols: [
      { index: "01", title: "ARAYÜZ", items: ["TypeScript", "Next.js 15", "React 19", "Tailwind CSS", "Framer Motion"] },
      { index: "02", title: "BACKEND & VERİ", items: ["Node.js", "Python", "PostgreSQL", "Supabase", "REST / GraphQL"] },
      { index: "03", title: "MASAÜSTÜ & YEREL", items: ["Electron", "C# / .NET", "Windows Araçları", "Unity Eklentileri", "PowerShell"] },
      { index: "04", title: "OTOMASYON & AI", items: ["MCP Sunucuları", "VS Code Eklentileri", "Git & GitHub CLI", "LLM API Entegrasyonu", "GitHub Actions"] },
    ],
    footerAria: "XXXKILICXXX Profil Alt Bilgi",
    footerLoc: "TÜRKİYE",
    footerRight: "ZİYARETİN İÇİN TEŞEKKÜRLER",
    footerSub: "ÖZEL VEKTÖR & GÖRSEL PROFİL  ·  CANLI GRAPHQL VERİSİ",
    footerSyncPrefix: "GÜNCEL ",
  },
};

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function cornerTicks(w, h, color, inset = 12, len = 9, opacity = 0.7) {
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

function renderTrToggleButton() {
  const W = 258;
  const H = 30;
  const extraStyle = `
    @keyframes dotPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    .dot-live { animation: dotPulse 2.4s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .dot-live { animation: none; } }
  `;
  return `${svgHeader(W, H, "Türkçe sürümü aynı sayfada aç", extraStyle)}
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="8" fill="${T.accentSoft}" stroke="${T.accentBorder}" stroke-width="1.2"/>
  <circle cx="16" cy="${H / 2}" r="3.2" fill="${T.accent}" class="dot-live"/>
  <text x="136" y="18.6" text-anchor="middle" class="mono" font-size="9.5" font-weight="700" letter-spacing="0.09em" fill="${T.accentBright}">TÜRKÇE SÜRÜMÜ AYNI SAYFADA AÇ</text>
</svg>
`;
}

function renderDockTile(idx, label) {
  const W = 236;
  const H = 40;
  return `${svgHeader(W, H, label)}
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="9" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <line x1="14" y1="0.9" x2="48" y2="0.9" stroke="${T.accent}" stroke-width="1.5" opacity="0.72"/>
  <text x="16" y="24" class="mono" font-size="9.5" font-weight="700" letter-spacing="0.08em" fill="${T.accent}">${esc(idx)}</text>
  <line x1="38" y1="13" x2="38" y2="27" stroke="${T.borderStrong}" stroke-width="1"/>
  <text x="49" y="23.8" class="mono" font-size="9.2" font-weight="600" letter-spacing="0.07em" fill="${T.textSec}">${esc(label)}</text>
</svg>
`;
}

function renderHero(lang, metrics, avatarDataUri) {
  const c = COPY[lang];
  const W = 1000;
  const H = 326;
  const cx = 834;
  const cy = 148;
  const rAvatar = 62;

  const welcomeEndX = lang === "tr" ? 248 : 238;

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
    ? `<image href="${avatarDataUri}" x="${cx - rAvatar}" y="${cy - rAvatar}" width="${rAvatar * 2}" height="${rAvatar * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatar-clip-${lang})"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${rAvatar}" fill="${T.surface}" clip-path="url(#avatar-clip-${lang})"/>
       <circle cx="${cx + 10}" cy="${cy - 8}" r="36" fill="${T.accent}" opacity="0.22" clip-path="url(#avatar-clip-${lang})"/>
       <circle cx="${cx - 4}" cy="${cy - 10}" r="34" fill="${T.bg}" clip-path="url(#avatar-clip-${lang})"/>`;

  return `${svgHeader(W, H, c.heroAria, extraStyle)}
  <defs>
    <clipPath id="hero-clip-${lang}">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <clipPath id="avatar-clip-${lang}">
      <circle cx="${cx}" cy="${cy}" r="${rAvatar}"/>
    </clipPath>
    <pattern id="hero-dots-${lang}" width="26" height="26" patternUnits="userSpaceOnUse">
      <circle cx="13" cy="13" r="1.0" fill="${T.dot}"/>
    </pattern>
    <linearGradient id="hero-bg-grad-${lang}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="hero-top-accent-${lang}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0"/>
      <stop offset="25%" stop-color="${T.accent}" stop-opacity="0.9"/>
      <stop offset="75%" stop-color="${T.accent}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hero-title-grad-${lang}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#CBD5E1"/>
    </linearGradient>
    <radialGradient id="avatar-glow-${lang}" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0.26"/>
      <stop offset="58%" stop-color="${T.accent}" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="left-ambient-${lang}" cx="20%" cy="40%" r="50%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0.07"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <g clip-path="url(#hero-clip-${lang})">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-bg-grad-${lang})"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#hero-dots-${lang})" opacity="0.8"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#left-ambient-${lang})"/>
    <rect x="0" y="0" width="${W}" height="2" fill="url(#hero-top-accent-${lang})"/>

    <circle cx="${cx}" cy="${cy}" r="118" fill="url(#avatar-glow-${lang})"/>

    <!-- Top status bar -->
    <line x1="0" y1="46" x2="${W}" y2="46" stroke="${T.border}" stroke-width="1"/>
    <circle cx="38" cy="23" r="3.6" fill="${T.live}" class="pulse-ring"/>
    <circle cx="38" cy="23" r="3.4" fill="${T.live}"/>
    <text x="53" y="26.5" class="mono" font-size="10.2" font-weight="600" letter-spacing="0.12em" fill="${T.text}">${esc(c.heroTopWelcome)}</text>
    <text x="${welcomeEndX}" y="26.5" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${T.textMuted}">·  ${esc(c.heroLocationShort)}</text>
    <text x="${W - 38}" y="26.5" text-anchor="end" class="mono" font-size="9.8" letter-spacing="0.10em" fill="${T.textMuted}">${esc(c.heroOnline)} ${esc(metrics.syncedAt.slice(0, 4))}  ·  @${esc(metrics.login)}</text>

    <!-- Primary identity block -->
    <line x1="42" y1="88" x2="66" y2="88" stroke="${T.accent}" stroke-width="1.8"/>
    <text x="77" y="92" class="mono" font-size="10.6" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">${esc(c.heroKicker)}</text>

    <text x="42" y="152" font-size="52" font-weight="800" letter-spacing="-0.02em" fill="url(#hero-title-grad-${lang})">${esc(metrics.login)}</text>

    <rect x="42" y="170" width="58" height="2.6" rx="1.3" fill="${T.accent}"/>

    <text x="42" y="204" font-size="15.2" font-weight="500" fill="${T.textSec}">${esc(c.heroSub1)}</text>
    <text x="42" y="229" font-size="13.4" font-weight="400" fill="${T.textMuted}">${esc(c.heroSub2)}</text>

    <!-- Right-side orbital frame with REAL GitHub profile avatar -->
    <g>
      <circle cx="${cx}" cy="${cy}" r="85" fill="none" stroke="${T.borderStrong}" stroke-width="1.1" stroke-dasharray="2.5 7.5" class="orbit-cw"/>
      <circle cx="${cx}" cy="${cy}" r="73" fill="none" stroke="${T.border}" stroke-width="1"/>
      <g class="orbit-ccw">
        <path d="M${(cx - 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)} A73 73 0 0 1 ${(cx + 51.6).toFixed(1)} ${(cy - 51.6).toFixed(1)}" fill="none" stroke="${T.accent}" stroke-width="1.8" stroke-linecap="round" opacity="0.88"/>
        <path d="M${(cx + 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)} A73 73 0 0 1 ${(cx - 51.6).toFixed(1)} ${(cy + 51.6).toFixed(1)}" fill="none" stroke="${T.accent}" stroke-width="1.6" stroke-linecap="round" opacity="0.52"/>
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

    <text x="42" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">${esc(c.heroMeta1Label)}</text>
    <text x="42" y="309" font-size="13.5" font-weight="600" fill="${T.text}">@${esc(metrics.login)}</text>

    <text x="276" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">${esc(c.heroMeta2Label)}</text>
    <text x="276" y="309" font-size="13.5" font-weight="600" fill="${T.text}">${esc(c.heroMeta2Value)}</text>

    <text x="526" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">${esc(c.heroMeta3Label)}</text>
    <text x="526" y="309" font-size="13.5" font-weight="600" fill="${T.text}">${esc(c.heroMeta3Value)}</text>

    <text x="776" y="289" class="mono" font-size="9" letter-spacing="0.13em" fill="${T.textMuted}">${esc(c.heroMeta4Label)}</text>
    <circle cx="781" cy="304.5" r="3.4" fill="${T.live}"/>
    <text x="793" y="309" font-size="13.5" font-weight="600" fill="${T.text}">${esc(c.heroMeta4Value)}</text>
  </g>

  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="none" stroke="${T.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, T.accent, 12, 9, 0.72)}
</svg>
`;
}

function renderAnimatedBanner(lang, jpgPath) {
  const c = COPY[lang];
  const W = 1000;
  const H = 340;
  const buf = fs.readFileSync(jpgPath);
  const dataUri = `data:image/jpeg;base64,${buf.toString("base64")}`;

  const extraStyle = `
    @keyframes cameraGlide {
      0%, 100% { transform: scale(1.015) translate(-7px, 0px); }
      50% { transform: scale(1.065) translate(7px, -3px); }
    }
    @keyframes hudFloatA {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-3.5px); }
    }
    @keyframes hudFloatB {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(3px); }
    }
    @keyframes beaconPulse {
      0% { transform: scale(1); opacity: 0.9; }
      75% { transform: scale(2.8); opacity: 0; }
      100% { transform: scale(2.8); opacity: 0; }
    }
    .camera-bg {
      transform-origin: ${W / 2}px ${H / 2}px;
      animation: cameraGlide 16s ease-in-out infinite;
    }
    .hud-float-a { animation: hudFloatA 5.8s ease-in-out infinite; }
    .hud-float-b { animation: hudFloatB 6.6s ease-in-out infinite; }
    .beacon-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: beaconPulse 2.8s ease-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .camera-bg, .hud-float-a, .hud-float-b, .beacon-ring { animation: none; }
    }
  `;

  const hudMarkup = c.hud
    .map((h, idx) => {
      const chipH = 26;
      const chipMidY = h.cy + chipH / 2;
      const lineEndX = h.cx + h.w / 2 < h.ax ? h.cx + h.w : h.cx > h.ax ? h.cx : h.cx + h.w / 2;
      const lineEndY = h.cy + chipH < h.ay && Math.abs(h.cx + h.w / 2 - h.ax) < 80 ? h.cy + chipH : chipMidY;
      const floatClass = idx % 2 === 0 ? "hud-float-a" : "hud-float-b";
      const delay = (idx * 0.45).toFixed(2);
      return `
    <g>
      <line x1="${h.ax}" y1="${h.ay}" x2="${lineEndX}" y2="${lineEndY}" stroke="${T.accent}" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>
      <circle cx="${h.ax}" cy="${h.ay}" r="4.5" fill="${T.accent}" opacity="0.65" class="beacon-ring" style="animation-delay:${delay}s"/>
      <circle cx="${h.ax}" cy="${h.ay}" r="3.4" fill="${T.accentBright}" stroke="#0D1117" stroke-width="1.2"/>
      <g class="${floatClass}" style="animation-delay:${delay}s">
        <rect x="${h.cx}" y="${h.cy}" width="${h.w}" height="${chipH}" rx="7" fill="${T.hudBg}" stroke="${T.accentBorder}" stroke-width="1.1"/>
        <circle cx="${h.cx + 12}" cy="${chipMidY}" r="2.6" fill="${T.accent}"/>
        <text x="${h.cx + 22}" y="${chipMidY + 3.4}" class="mono" font-size="9.2" font-weight="700" letter-spacing="0.09em" fill="${T.text}">${esc(h.label)}</text>
      </g>
    </g>`;
    })
    .join("");

  return `${svgHeader(W, H, c.bannerAria, extraStyle)}
  <defs>
    <clipPath id="banner-clip-${lang}">
      <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16"/>
    </clipPath>
    <linearGradient id="banner-edge-top-${lang}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${T.accent}" stop-opacity="0"/>
      <stop offset="30%" stop-color="${T.accent}" stop-opacity="0.8"/>
      <stop offset="70%" stop-color="${T.accent}" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="${T.accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="banner-vignette-${lang}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0B0F16" stop-opacity="0.22"/>
      <stop offset="25%" stop-color="#0B0F16" stop-opacity="0"/>
      <stop offset="80%" stop-color="#0B0F16" stop-opacity="0"/>
      <stop offset="100%" stop-color="#0B0F16" stop-opacity="0.34"/>
    </linearGradient>
  </defs>

  <g clip-path="url(#banner-clip-${lang})">
    <g class="camera-bg">
      <image href="${dataUri}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>
    </g>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#banner-vignette-${lang})"/>
    <rect x="0" y="0" width="${W}" height="1.8" fill="url(#banner-edge-top-${lang})"/>
    <rect x="0" y="${H - 1.5}" width="${W}" height="1.5" fill="url(#banner-edge-top-${lang})" opacity="0.55"/>

    ${hudMarkup}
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

function renderCraft(lang) {
  const c = COPY[lang];
  const W = 1000;
  const H = 362;
  const coords = [
    [28, 60],
    [508, 60],
    [28, 210],
    [508, 210],
  ];

  const cardMarkup = c.craftCards
    .map((card, i) => {
      const [x, y] = coords[i];
      const cw = 464;
      const ch = 132;
      return `
  <g>
    <rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <line x1="${x + 22}" y1="${y + 0.9}" x2="${x + 92}" y2="${y + 0.9}" stroke="${T.accent}" stroke-width="1.8" opacity="0.78"/>

    <g transform="translate(${x + 24}, ${y + 20})">
      ${craftIcon(card.icon, T.accent)}
    </g>
    <text x="${x + 58}" y="${y + 33}" font-size="18.2" font-weight="700" letter-spacing="-0.015em" fill="${T.text}">${esc(card.title)}</text>
    <text x="${x + cw - 24}" y="${y + 32}" text-anchor="end" class="mono" font-size="8.8" font-weight="600" letter-spacing="0.10em" fill="${T.accent}">${esc(card.index)} <tspan fill="${T.textMuted}">/ ${esc(card.tag)}</tspan></text>

    <text x="${x + 24}" y="${y + 62}" font-size="12.8" fill="${T.textSec}">
      <tspan x="${x + 24}" dy="0">${esc(card.line1)}</tspan>
      <tspan x="${x + 24}" dy="19">${esc(card.line2)}</tspan>
    </text>

    <line x1="${x + 24}" y1="${y + 98}" x2="${x + cw - 24}" y2="${y + 98}" stroke="${T.border}" stroke-width="1"/>
    <text x="${x + 24}" y="${y + 118}" class="mono" font-size="10.2" letter-spacing="0.03em" fill="${T.textMuted}">${esc(card.stack)}</text>
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, c.craftAria)}
  <defs>
    <linearGradient id="craft-bg-${lang}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#craft-bg-${lang})" stroke="${T.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">${esc(c.craftLeft)}</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${T.textMuted}">${esc(c.craftRight)}</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

  ${cardMarkup}
</svg>
`;
}

function renderTelemetry(lang, metrics) {
  const c = COPY[lang];
  const W = 1000;
  const H = 320;

  const kpiValues = [
    String(metrics.repoCount).padStart(2, "0"),
    `${metrics.totalContributions}+`,
    String(metrics.languageTotalCount).padStart(2, "0"),
    metrics.createdYear,
  ];
  const kpiX = [28, 268, 508, 748];

  const kpiMarkup = c.telKpis
    .map(
      (k, i) => `
  <g>
    <rect x="${kpiX[i]}" y="60" width="224" height="76" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
    <text x="${kpiX[i] + 20}" y="81" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${T.textMuted}">${esc(k.label)}</text>
    <text x="${kpiX[i] + 20}" y="110" font-size="28" font-weight="700" letter-spacing="-0.02em" fill="${T.text}">${esc(kpiValues[i])}</text>
    <text x="${kpiX[i] + 20}" y="126" class="mono" font-size="8.8" letter-spacing="0.04em" fill="${T.textSec}">${esc(k.sub)}</text>
  </g>`,
    )
    .join("");

  // Byte-weighted Language Distribution panel (left half: x=28, y=150, w=464, h=152)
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

  // Expanded 52-week Activity Pulse panel (right half: x=508, y=150, w=464, h=152)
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

  const pulseBars = weeks
    .map((count, i) => {
      const x = (pulseX + i * step).toFixed(1);
      if (count === 0) {
        return `<rect x="${x}" y="${pulseBottom - 4}" width="${pBarW.toFixed(1)}" height="4" rx="1.2" fill="${T.barEmpty}"/>`;
      }
      const h = Math.max(10, Math.round((count / maxWeek) * pulseMaxH));
      const opacity = (0.58 + 0.42 * (count / maxWeek)).toFixed(2);
      return `<rect x="${x}" y="${pulseBottom - h}" width="${pBarW.toFixed(1)}" height="${h}" rx="1.6" fill="url(#pulse-bar-grad-${lang})" opacity="${opacity}"/>`;
    })
    .join("");

  return `${svgHeader(W, H, c.telAria)}
  <defs>
    <linearGradient id="tel-bg-${lang}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
    <linearGradient id="pulse-bar-grad-${lang}" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${T.accentBright}"/>
      <stop offset="100%" stop-color="${T.accentDeep}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#tel-bg-${lang})" stroke="${T.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">${esc(c.telLeft)}</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.10em" fill="${T.textMuted}">${esc(c.telRightPrefix)}${esc(metrics.syncedAt)}</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

  ${kpiMarkup}

  <!-- Left panel: Byte-Weighted Language Distribution -->
  <rect x="28" y="150" width="464" height="152" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <text x="48" y="170" class="mono" font-size="8.8" font-weight="600" letter-spacing="0.12em" fill="${T.textMuted}">${esc(c.langTitle)}</text>
  <text x="472" y="170" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.10em" fill="${T.accent}">${esc(c.langRight)}</text>
  ${stackedSegments}
  ${langRows}

  <!-- Right panel: 52-Week Activity Pulse -->
  <rect x="508" y="150" width="464" height="152" rx="12" fill="${T.surface}" stroke="${T.border}" stroke-width="1.1"/>
  <text x="528" y="170" class="mono" font-size="8.8" font-weight="600" letter-spacing="0.12em" fill="${T.textMuted}">${esc(c.pulseTitle)}</text>
  <text x="952" y="170" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.08em" fill="${T.textSec}">${esc(c.pulsePeakPrefix)}${rawMax}${esc(c.pulseWeekUnit)} · ${activeWeeks}${esc(c.pulseActiveSuffix)}</text>

  <line x1="528" y1="194" x2="952" y2="194" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>
  <line x1="528" y1="224" x2="952" y2="224" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>
  <line x1="528" y1="254" x2="952" y2="254" stroke="${T.gridLine}" stroke-width="1" stroke-dasharray="3 4"/>

  ${pulseBars}

  <text x="528" y="291" class="mono" font-size="8.2" letter-spacing="0.10em" fill="${T.textMuted}">${esc(c.pulseStart)}</text>
  <text x="952" y="291" text-anchor="end" class="mono" font-size="8.2" letter-spacing="0.10em" fill="${T.textMuted}">${esc(c.pulseEnd)}</text>
</svg>
`;
}

function renderStack(lang) {
  const c = COPY[lang];
  const W = 1000;
  const H = 248;
  const colW = 236;
  const startX = 28;

  const colsMarkup = c.stackCols
    .map((col, i) => {
      const x = startX + i * colW;
      const divider =
        i > 0
          ? `<line x1="${x}" y1="62" x2="${x}" y2="222" stroke="${T.border}" stroke-width="1"/>`
          : "";
      const pad = i === 0 ? 0 : 22;
      const tx = x + pad;
      const itemsMarkup = col.items
        .map(
          (item, j) => `
      <rect x="${tx}" y="${107 + j * 25}" width="4.5" height="4.5" rx="1" fill="${T.accent}" opacity="0.88"/>
      <text x="${tx + 14}" y="${112.5 + j * 25}" font-size="13.2" font-weight="400" fill="${T.textSec}">${esc(item)}</text>`,
        )
        .join("");

      return `
  <g>
    ${divider}
    <text x="${tx}" y="75" class="mono" font-size="10.0" font-weight="700" letter-spacing="0.10em" fill="${T.accent}">${esc(col.index)} <tspan fill="${T.text}">${esc(col.title)}</tspan></text>
    <line x1="${tx}" y1="86" x2="${tx + 28}" y2="86" stroke="${T.accent}" stroke-width="1.6" opacity="0.72"/>
    ${itemsMarkup}
  </g>`;
    })
    .join("");

  return `${svgHeader(W, H, c.stackAria)}
  <defs>
    <linearGradient id="stack-bg-${lang}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#stack-bg-${lang})" stroke="${T.border}" stroke-width="1.2"/>

  <text x="28" y="30" class="mono" font-size="10.8" font-weight="600" letter-spacing="0.13em" fill="${T.accent}">${esc(c.stackLeft)}</text>
  <text x="${W - 28}" y="30" text-anchor="end" class="mono" font-size="10" letter-spacing="0.11em" fill="${T.textMuted}">${esc(c.stackRight)}</text>
  <line x1="28" y1="45" x2="${W - 28}" y2="45" stroke="${T.border}" stroke-width="1"/>

  ${colsMarkup}
</svg>
`;
}

function renderFooter(lang, metrics) {
  const c = COPY[lang];
  const W = 1000;
  const H = 74;

  return `${svgHeader(W, H, c.footerAria)}
  <defs>
    <linearGradient id="foot-bg-${lang}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${T.bgTop}"/>
      <stop offset="100%" stop-color="${T.bgBottom}"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="url(#foot-bg-${lang})" stroke="${T.border}" stroke-width="1.2"/>
  ${cornerTicks(W, H, T.accent, 10, 7, 0.55)}

  <text x="32" y="32" class="mono" font-size="10.6" font-weight="700" letter-spacing="0.12em" fill="${T.text}">${esc(metrics.login)}  ·  ${esc(c.footerLoc)}</text>
  <text x="${W - 32}" y="32" text-anchor="end" class="mono" font-size="10.4" font-weight="600" letter-spacing="0.10em" fill="${T.accent}">${esc(c.footerRight)}  ·  @${esc(metrics.login)}</text>

  <text x="32" y="51" class="mono" font-size="8.8" letter-spacing="0.12em" fill="${T.textMuted}">${esc(c.footerSub)}</text>
  <text x="${W - 32}" y="51" text-anchor="end" class="mono" font-size="8.8" letter-spacing="0.11em" fill="${T.textMuted}">${esc(c.footerSyncPrefix)}${esc(metrics.syncedAt)}</text>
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
    ["btn-tr-toggle.svg", renderTrToggleButton()],
    ["hero-en.svg", renderHero("en", metrics, avatarDataUri)],
    ["hero-tr.svg", renderHero("tr", metrics, avatarDataUri)],
    ["banner-en.svg", renderAnimatedBanner("en", darkBannerJpg)],
    ["banner-tr.svg", renderAnimatedBanner("tr", darkBannerJpg)],
    ["craft-en.svg", renderCraft("en")],
    ["craft-tr.svg", renderCraft("tr")],
    ["telemetry-en.svg", renderTelemetry("en", metrics)],
    ["telemetry-tr.svg", renderTelemetry("tr", metrics)],
    ["stack-en.svg", renderStack("en")],
    ["stack-tr.svg", renderStack("tr")],
    ["footer-en.svg", renderFooter("en", metrics)],
    ["footer-tr.svg", renderFooter("tr", metrics)],
  ];

  for (const lang of ["en", "tr"]) {
    COPY[lang].dock.forEach((d, idx) => {
      outputs.push([`dock-0${idx + 1}-${lang}.svg`, renderDockTile(d.idx, d.label)]);
    });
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
