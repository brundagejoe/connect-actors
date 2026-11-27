// The dataset format the app loads. Produced by scripts/build-data.ts from TMDB,
// or converted from the small hand-entered prototype data.
import { PROTOTYPE_DATA } from './data.ts'
import type { TitleType } from './data.ts'

export interface DatasetPerson {
  name: string
  /** TMDB image path like "/abc.jpg", or a full URL. */
  img?: string
  /** TMDB popularity; used to pick well-known starting actors. */
  pop?: number
}

export interface DatasetTitle {
  /** Unique within the dataset, e.g. "m603" (movie) or "tv1396". */
  id: string
  name: string
  type: TitleType
  year?: number
  img?: string
  /** Person ids, in billing order. */
  cast: string[]
  /** TV guest stars / recurring cast beyond the main cast (person ids). */
  guests?: string[]
  /** [person id, job] */
  crew: [string, string][]
}

export interface Dataset {
  source: 'tmdb' | 'prototype'
  generatedAt?: string
  people: Record<string, DatasetPerson>
  titles: DatasetTitle[]
}

export function prototypeDataset(): Dataset {
  const people: Record<string, DatasetPerson> = {}
  const titles = PROTOTYPE_DATA.map((rec): DatasetTitle => {
    for (const name of [...rec.cast, ...rec.crew.map(([n]) => n)]) people[name] ??= { name }
    return { id: rec.title, name: rec.title, type: rec.type, year: rec.year, cast: rec.cast, crew: rec.crew }
  })
  return { source: 'prototype', people, titles }
}

/** Turn a stored image path into a URL. TMDB paths start with "/". */
export function imageUrl(img: string | undefined, size = 'w185'): string | undefined {
  if (!img) return undefined
  return img.startsWith('/') ? `https://image.tmdb.org/t/p/${size}${img}` : img
}

/** Load the generated TMDB dataset if the site has one, else fall back to the prototype. */
export async function loadDataset(): Promise<Dataset> {
  try {
    const res = await fetch(new URL('data.json', document.baseURI))
    if (res.ok) return (await res.json()) as Dataset
  } catch {
    // fall through to the prototype data
  }
  return prototypeDataset()
}
