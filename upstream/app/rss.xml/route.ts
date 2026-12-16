import process from 'node:process'
import RSS from 'rss'
import { siteConfig } from '@/lib/config'
import { renderMarkdown } from '@/lib/markdown'
import { getBaseUrl } from '@/lib/url'
import { getWeeklyListUncached } from '@/lib/weekly/data'

const RSS_CACHE_TTL_SECONDS = 21600

export const dynamic = 'force-dynamic'

export async function GET() {
  const baseUrl = getBaseUrl()

  if (!baseUrl) {
    console.error('NEXT_PUBLIC_BASE_URL is required to generate RSS feed')
    return new Response('Server configuration error', { status: 500 })
  }

  const cacheKey = new Request(`${baseUrl}/rss.xml`, { method: 'GET' })
  const edgeCache = typeof caches !== 'undefined'
    ? (caches as CacheStorage & { default?: Cache }).default
    : undefined

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(cacheKey)
      if (cached) {
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: new Headers(cached.headers),
        })
      }
    }
    catch {
      // Fall through to regenerate the feed if edge cache is unavailable.
    }
  }

  const weeklyResult = await getWeeklyListUncached({ pageSize: 10 })
  const weeks = weeklyResult.items

  const feed = new RSS({
    title: siteConfig.title,
    description: siteConfig.description,
    feed_url: `${baseUrl}/rss.xml`,
    site_url: baseUrl,
    image_url: `${baseUrl}/favicon.ico`,
    language: 'zh-CN',
    pubDate: new Date(),
    copyright: `Copyright ${new Date().getFullYear()} ${siteConfig.title}`,
    ttl: 1440, // 24 hours in minutes
  })

  weeks.forEach((week) => {
    const weekUrl = `${baseUrl}/weekly/${week.slug}`

    feed.item({
      title: week.title,
      url: weekUrl,
      guid: weekUrl,
      date: new Date(week.publishDate),
      author: siteConfig.authors[0].name,
      description: week.summary,
      custom_elements: [
        {
          'content:encoded': {
            _cdata: `
              ${renderMarkdown(week.content)}
              ${process.env.NEXT_TRACKING_IMAGE ? `<img src="${process.env.NEXT_TRACKING_IMAGE}/${week.slug}" alt="${week.title}" width="1" height="1" loading="lazy" aria-hidden="true" style="opacity: 0;pointer-events: none;" />` : ''}
            `,
          },
        },
      ],
    })
  })

  const response = new Response(feed.xml({ indent: true }), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': `public, s-maxage=${RSS_CACHE_TTL_SECONDS}, max-age=300, stale-while-revalidate=86400`,
      'Cloudflare-CDN-Cache-Control': `public, max-age=${RSS_CACHE_TTL_SECONDS}, stale-while-revalidate=86400, stale-if-error=604800`,
    },
  })

  if (edgeCache) {
    try {
      await edgeCache.put(cacheKey, response.clone())
    }
    catch {
      // Ignore cache write errors so feed delivery still succeeds.
    }
  }

  return response
}
