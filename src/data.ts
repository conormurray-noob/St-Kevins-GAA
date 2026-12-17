export type Page =
  | 'home'
  | 'news'
  | 'fixtures'
  | 'calendar'
  | 'lotto'
  | 'gallery'
  | 'social'
  | 'community'
  | 'saints'
  | 'bookings'
  | 'bookings-admin'
  | 'sponsors'
  | 'teams'
  | 'club'

export interface NewsArticle {
  id: string
  title: string
  excerpt: string
  body: string
  category: string
  date: string
  image: string
  featured?: boolean
  tags: string[]
}

export interface TeamMentor {
  name: string
  role: string
  phone?: string
  email?: string
}

export interface Team {
  name: string
  section: string
  code: 'Men' | 'Ladies' | 'Mixed'
  mentors: TeamMentor[]
}

export interface Fixture {
  id: number
  competition: string
  code?: 'Men' | 'Ladies'
  team: string
  home: string
  away: string
  date: string
  iso?: string
  time?: string
  venue: string
  homeScore?: string
  awayScore?: string
}

export interface CommitteeMember {
  role: string
  name: string
  email?: string
}

export interface CommunityActivity {
  title: string
  when?: string
  description: string
  image?: string
}

export interface Facility {
  name: string
  description: string
  rate?: string
  note?: string
  onlineBooking?: boolean
  hirePerHour?: number | null
}

export interface ClubEvent {
  title: string
  date: string
  time?: string
  venue?: string
  type: 'Match' | 'Training' | 'Event' | 'Booking' | 'Community'
}

export interface ClubDocument {
  title: string
  category: string
  file?: string
  note?: string
}

export interface SaintsInfo {
  intro: string
  hours: string
  openingHours: { days: string; times: string }[]
  managers: { name: string; role: string; phone: string }[]
  photos: GalleryImage[]
  menuNote: string
  menu: {
    section: string
    note?: string
    items: { name: string; description?: string; price: string; allergens?: string }[]
  }[]
  allergenKey?: string
}

export interface SponsorEntry {
  name: string
  tier: string
  description?: string
  url?: string
  logo?: string
}

export interface ClubPolicy {
  title: string
  summary: string
  points: string[]
  file?: string
  updated?: string
}

export interface StrategyPillar {
  title: string
  tagline: string
  objectives: { title: string; text: string }[]
}

export interface LottoDraw {
  date: string
  numbers: number[]
  jackpot: string
  jackpotWon: boolean
  winners: { name: string; prize: string }[]
}

export interface TrainingSession {
  day: string
  team: string
  time: string
  venue: string
  coach: string
}

export interface SocialPost {
  platform: 'instagram' | 'twitter' | 'facebook'
  author: string
  handle: string
  date: string
  text: string
  image?: string
  likes: number
  comments: number
}

export interface GalleryImage {
  image: string
  caption: string
}

export interface ClubDetails {
  name: string
  irishName: string
  founded: number
  grounds: string
  email: string
  phone: string
  twitter: string
  facebook: string
  instagram: string
  membershipUrl?: string
  whatsappUrl?: string
}

export interface LottoInfo {
  currentJackpot: string
  nextDraw: string
  entriesClose: string
  playUrl: string
  /** Ticket options from the ClubZap shop, kept up to date by the nightly sync */
  tickets?: LottoTicket[]
  draws: LottoDraw[]
}

export interface LottoTicket {
  name: string
  detail: string
  price: string
  url: string
}
