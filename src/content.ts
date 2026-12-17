// Loads everything editable through the CMS (/admin) from content/*.json.
// Decap CMS writes these files; Vite bundles them at build time. Publishing
// from the editor doesn't rebuild the site (each rebuild costs Netlify
// credits): a GitHub Action bundles content/ into content/live.json, and
// loadLiveContent() swaps that in when it's newer than this build.
import type {
  ClubDetails,
  ClubDocument,
  ClubPolicy,
  ClubEvent,
  CommitteeMember,
  CommunityActivity,
  Facility,
  Fixture,
  GalleryImage,
  LottoInfo,
  NewsArticle,
  SaintsInfo,
  SocialPost,
  SponsorEntry,
  StrategyPillar,
  Team,
  TrainingSession,
} from './data'

import clubJson from '../content/club.json'
import lottoJson from '../content/lotto.json'
import fixturesJson from '../content/fixtures.json'
import scheduleJson from '../content/schedule.json'
import galleryJson from '../content/gallery.json'
import socialJson from '../content/social.json'
import committeeJson from '../content/committee.json'
import communityJson from '../content/community.json'
import facilitiesJson from '../content/facilities.json'
import eventsJson from '../content/events.json'
import documentsJson from '../content/documents.json'
import strategyJson from '../content/strategy.json'
import policiesJson from '../content/policies.json'
import saintsJson from '../content/saints.json'
import sponsorsJson from '../content/sponsors.json'
import teamsJson from '../content/teams.json'

interface NewsFile {
  title: string
  date: string
  category: string
  image: string
  excerpt: string
  featured?: boolean
  tags?: string[]
  body: string
}

function displayDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

// Everything the editor can change, exactly as stored in content/
const bundled = {
  club: clubJson,
  lotto: lottoJson,
  fixtures: fixturesJson,
  schedule: scheduleJson,
  gallery: galleryJson,
  social: socialJson,
  committee: committeeJson,
  community: communityJson,
  facilities: facilitiesJson,
  events: eventsJson,
  documents: documentsJson,
  strategy: strategyJson,
  policies: policiesJson,
  saints: saintsJson,
  sponsors: sponsorsJson,
  teams: teamsJson,
  news: Object.fromEntries(
    Object.entries(import.meta.glob('../content/news/*.json', { eager: true, import: 'default' })).map(([path, file]) => [
      path.replace('../', ''),
      file,
    ]),
  ) as Record<string, NewsFile>,
}
type RawContent = typeof bundled

type RawFixture = Omit<Fixture, 'id' | 'code'> & { code?: string }

// `code` arrives as a plain string from JSON; anything but 'Ladies' is men's
const withCode = (f: RawFixture, i: number): Fixture => ({
  ...f,
  id: i,
  code: f.code === 'Ladies' ? 'Ladies' : 'Men',
})

export function normaliseFixtures(json: { fixtures: RawFixture[]; results: RawFixture[] }) {
  return { fixtures: json.fixtures.map(withCode), results: json.results.map(withCode) }
}

export const { fixtures, results } = normaliseFixtures(fixturesJson as { fixtures: RawFixture[]; results: RawFixture[] })

// Each of these is reassigned when newer content arrives (see loadLiveContent)
export let teamsIntro: string
export let teams: Team[]
export let news: NewsArticle[]
export let club: ClubDetails
export let lotto: LottoInfo
export let schedule: TrainingSession[]
export let galleryImages: GalleryImage[]
export let socialPosts: SocialPost[]
export let sponsors: string[]
export let sponsorsPage: { intro: string; becomeText: string; sponsors: SponsorEntry[] }
export let committee: CommitteeMember[]
export let communityIntro: string
export let communityActivities: CommunityActivity[]
export let facilitiesIntro: string
export let bookingEmail: string
export let facilities: Facility[]
export let events: ClubEvent[]
export let documents: ClubDocument[]
export let strategy: { vision: string; values: string; pillars: StrategyPillar[] }
export let policiesIntro: string
export let policies: ClubPolicy[]
export let saints: SaintsInfo

function build(r: RawContent) {
  teamsIntro = r.teams.intro
  teams = r.teams.teams as Team[]
  news = Object.entries(r.news)
    .map(([path, file]) => ({
      ...file,
      id: path,
      featured: file.featured ?? false,
      tags: file.tags ?? [],
      sortKey: file.date,
      date: displayDate(file.date),
    }))
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
  club = r.club
  lotto = r.lotto
  schedule = r.schedule.sessions
  galleryImages = r.gallery.images
  socialPosts = r.social.posts as SocialPost[]
  // Names shown on the home-page sponsor strip ("your business here" placeholders excluded)
  sponsors = r.sponsors.sponsors.filter((s) => !s.name.toLowerCase().includes('your business')).map((s) => s.name)
  sponsorsPage = r.sponsors as typeof sponsorsPage
  committee = r.committee.members
  communityIntro = r.community.intro
  communityActivities = r.community.activities
  facilitiesIntro = r.facilities.intro
  bookingEmail = r.facilities.bookingEmail
  facilities = r.facilities.facilities
  events = r.events.events as ClubEvent[]
  documents = r.documents.documents
  strategy = r.strategy
  policiesIntro = r.policies.intro
  policies = r.policies.policies
  saints = r.saints
}
build(bundled)

declare const __CONTENT_TIME__: number
const LIVE_URL = 'https://raw.githubusercontent.com/conormurray-noob/St-Kevins-GAA/main/content/live.json'
const UPLOADS = 'https://raw.githubusercontent.com/conormurray-noob/St-Kevins-GAA/main/public/uploads/'

// Photos uploaded since the last rebuild aren't on Netlify yet, so load them from GitHub
const fromGitHub = (v: unknown): unknown =>
  typeof v === 'string' && v.startsWith('/uploads/')
    ? UPLOADS + v.slice('/uploads/'.length)
    : Array.isArray(v)
      ? v.map(fromGitHub)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromGitHub(x)]))
        : v

/** Swaps in the latest published content. Resolves true if anything changed. */
export async function loadLiveContent(): Promise<boolean> {
  try {
    const res = await fetch(LIVE_URL)
    if (!res.ok) return false
    const live = (await res.json()) as { contentTime?: number; content?: Partial<RawContent> }
    // This build may already be newer, e.g. straight after a code change
    if (!live.content || (live.contentTime ?? 0) < __CONTENT_TIME__) return false
    build({ ...bundled, ...(fromGitHub(live.content) as Partial<RawContent>) })
    return true
  } catch {
    return false // keep what was built
  }
}
