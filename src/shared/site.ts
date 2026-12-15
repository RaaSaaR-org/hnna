/**
 * Site registry. Single source of truth for pages, nav, partners and external links.
 * Imported by BOTH vite.config.ts (Node, for HTML partials/OG tags) and browser code,
 * so keep it free of DOM / three.js imports.
 * Owner: scaffold (shared). Page agents: read-only. Ask the orchestrator for changes.
 */

export interface UseCaseEntry {
  /** URL slug, folder under /use-cases/<slug>/ and src/pages/<slug>/ */
  slug: string
  /** Short code shown in nav and eyebrows */
  code: string
  /** Nav label (EN / DE) */
  label: { en: string; de: string }
  /** Partner shown next to the use case. Logos need partner approval: text only. */
  partner: string
  /** One-line status chip (tone = chip colour: measured teal, concept amber, orange = open next step, blocked red).
   *  Keep it short (it must fit on one line in the nav menu, the burger and the "where next" cards). */
  status: { en: string; de: string; tone: 'measured' | 'blocked' | 'concept' | 'orange' }
  /** Optional context after the partner name in the nav menu and the cards ("Partner · short note"). Do not repeat the status chip. */
  note?: { en: string; de: string }
}

export const SITE = {
  name: 'HNNA',
  longName: 'Humans Need Not Apply',
  /** Absolute origin used for canonical + og:image. Override with VITE_SITE_URL in .env */
  defaultUrl: 'https://hnna.emai.dev',
  period: { en: 'June – December 2026', de: 'Juni – Dezember 2026' },
  contactMail: 'info@EmAI.dev',
  links: {
    emai: 'https://www.emai.dev/en',
    emaiNews: 'https://www.emai.dev/en/news/esf-innovation-community',
    emaiContact: 'https://www.emai.dev/en#contact',
    esfProject: 'https://eastsidefab.de/projekt/humansneednotapply/',
    esf: 'https://eastsidefab.de/',
    zema: 'https://www.zema.de/',
    imprint: 'https://www.emai.dev/en/impressum',
    privacy: 'https://www.emai.dev/en/datenschutz',
    unitreeLicense: 'licenses/unitree-g1.txt',
    datasetLicense: 'licenses/dataset-CC-BY-4.0.txt',
    /** Source of the apple replay (NVIDIA, CC BY 4.0); credited in the footer with a "modified" note. */
    datasetSource: 'https://huggingface.co/datasets/nvidia/GR00T-N1.7-AppleToPlate',
  },
} as const

export const USE_CASES: UseCaseEntry[] = [
  {
    slug: 'thyssenkrupp-sheet-metal',
    code: 'UC-01',
    label: { en: 'Sheet-metal pick & place', de: 'Blechteile Pick & Place' },
    partner: 'thyssenkrupp Automotive Body Solutions',
    status: { en: '250 real demos · trained', de: '250 echte Demos · trainiert', tone: 'measured' },
  },
  {
    slug: 'villeroy-boch-ceramics',
    code: 'UC-02',
    label: { en: 'Ceramics decoration', de: 'Keramik-Dekoration' },
    partner: 'Villeroy & Boch',
    // open, not blocked: the decision on the way forward (tool or adapted task) is on the agenda of the final jour
    // fixe (10.12.2026). The chip text must stay identical to the UC-02 hero chip
    // (use-cases/villeroy-boch-ceramics/index.html .hero__meta) and the home UC-02 card chip: change all three
    // together. The date sits in the note (one-line chip). EN date '10 Dec' (10.12. reads as 12 October in the US).
    // Update once the decision is minuted.
    status: { en: 'Next step: touch', de: 'Nächster Schritt: Tastsinn', tone: 'orange' },
    note: { en: 'decision on 10 Dec', de: 'Entscheidung am 10.12.' },
  },
]

/**
 * Standalone pages outside /use-cases/: build inputs (vite.config.ts), sitemap, footer "Explore" list and the
 * 404 page cards. The header nav entry is written in src/partials/header.html.
 */
export const PAGES = [
  {
    slug: 'virtual-tour',
    label: { en: 'Visit the robot', de: 'Roboter besuchen' },
    /** short code + context line for cards (404 page) */
    code: 'TOUR',
    sub: 'ZeMA Halle 10 · Saarbrücken',
    status: { en: '3D reconstruction · illustrative', de: '3D-Rekonstruktion · illustrativ', tone: 'concept' },
  },
] as const

export function pagePath(slug: string) {
  return `${slug}/`
}

/** In-page anchors on the landing page that appear in the main nav. */
export const HOME_SECTIONS = [
  { id: 'project', label: { en: 'Project', de: 'Projekt' } },
  { id: 'results', label: { en: 'Results', de: 'Ergebnisse' } },
  { id: 'learnings', label: { en: 'Learnings', de: 'Erkenntnisse' } },
  { id: 'future', label: { en: 'What’s next', de: 'Ausblick' } },
  { id: 'partners', label: { en: 'Partners', de: 'Partner' } },
] as const

export function useCasePath(slug: string) {
  return `use-cases/${slug}/`
}
