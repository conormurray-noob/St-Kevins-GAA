// Fixtures and lotto results change almost nightly. Rebuilding the site for
// each change burns Netlify credits (free plan: 300/month, 15 per deploy), so
// pages render the copy bundled at build time and then swap in the latest
// version straight from the GitHub repo, which the nightly sync updates.
// netlify.toml skips rebuilds when only these two files change.
import { useEffect, useState } from 'react'
import type { Fixture, LottoInfo } from './data'
import { fixtures as bundledFixtures, lotto as bundledLotto, normaliseFixtures, results as bundledResults } from './content'

const RAW = 'https://raw.githubusercontent.com/conormurray-noob/St-Kevins-GAA/main/content'

const cache = new Map<string, Promise<unknown>>()
function fetchJson(file: string): Promise<unknown> {
  if (!cache.has(file)) {
    cache.set(
      file,
      fetch(`${RAW}/${file}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    )
  }
  return cache.get(file)!
}

export function useFixtures(): { fixtures: Fixture[]; results: Fixture[] } {
  const [data, setData] = useState({ fixtures: bundledFixtures, results: bundledResults })
  useEffect(() => {
    let live = true
    fetchJson('fixtures.json')
      .then((json) => {
        const j = json as { fixtures?: unknown[]; results?: unknown[] }
        if (live && Array.isArray(j.fixtures) && Array.isArray(j.results)) {
          setData(normaliseFixtures(j as Parameters<typeof normaliseFixtures>[0]))
        }
      })
      .catch(() => {}) // keep the bundled copy
    return () => {
      live = false
    }
  }, [])
  return data
}

export function useLotto(): LottoInfo {
  const [data, setData] = useState<LottoInfo>(bundledLotto)
  useEffect(() => {
    let live = true
    fetchJson('lotto.json')
      .then((json) => {
        const j = json as LottoInfo
        // keep the bundled ticket list if the fetched copy hasn't got one
        if (live && j.currentJackpot && Array.isArray(j.draws)) setData({ ...j, tickets: j.tickets?.length ? j.tickets : bundledLotto.tickets })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return data
}
