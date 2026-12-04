// Loads everything editable through the CMS (/admin) from content/*.json.
// Decap CMS writes these files; Vite bundles them at build time.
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

export const teamsIntro: string = teamsJson.intro

export const teams: Team[] = teamsJson.teams as Team[]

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

const newsFiles = import.meta.glob('../content/news/*.json', {
  eager: true,
}) as Record<string, { default: NewsFile }>

function displayDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export const news: NewsArticle[] = Object.entries(newsFiles)
  .map(([path, mod]) => ({
    ...mod.default,
    id: path,
    featured: mod.default.featured ?? false,
    tags: mod.default.tags ?? [],
    sortKey: mod.default.date,
    date: displayDate(mod.default.date),
  }))
  .sort((a, b) => b.sortKey.localeCompare(a.sortKey))

export const club: ClubDetails = clubJson

export const lotto: LottoInfo = lottoJson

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

export const schedule: TrainingSession[] = scheduleJson.sessions

export const galleryImages: GalleryImage[] = galleryJson.images

export const socialPosts: SocialPost[] = socialJson.posts as SocialPost[]

// Names shown on the home-page sponsor strip ("your business here" placeholders excluded)
export const sponsors: string[] = sponsorsJson.sponsors
  .filter((s) => !s.name.toLowerCase().includes('your business'))
  .map((s) => s.name)

export const sponsorsPage: { intro: string; becomeText: string; sponsors: SponsorEntry[] } =
  sponsorsJson as { intro: string; becomeText: string; sponsors: SponsorEntry[] }

export const committee: CommitteeMember[] = committeeJson.members

export const communityIntro: string = communityJson.intro

export const communityActivities: CommunityActivity[] = communityJson.activities

export const facilitiesIntro: string = facilitiesJson.intro

export const bookingEmail: string = facilitiesJson.bookingEmail

export const facilities: Facility[] = facilitiesJson.facilities

export const events: ClubEvent[] = eventsJson.events as ClubEvent[]

export const documents: ClubDocument[] = documentsJson.documents

export const strategy: { vision: string; values: string; pillars: StrategyPillar[] } = strategyJson

export const policiesIntro: string = policiesJson.intro

export const policies: ClubPolicy[] = policiesJson.policies

export const saints: SaintsInfo = saintsJson
