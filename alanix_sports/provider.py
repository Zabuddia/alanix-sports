"""ESPN transport and bounded, coalescing in-memory cache."""
import asyncio
import re
import time
from collections import OrderedDict
from datetime import datetime, timezone
from urllib.parse import urlsplit

import httpx

LEAGUES = {
    'cfb': ('football/college-football', 'College football', '80'),
    'cbb': ('basketball/mens-college-basketball', 'College basketball', '50'),
    'nfl': ('football/nfl', 'NFL', None),
    'nba': ('basketball/nba', 'NBA', None),
}
BASE = 'https://site.api.espn.com/apis/'
ASSETS = 'https://a.espncdn.com'


class Provider:
    def __init__(self):
        self.client = httpx.AsyncClient(timeout=12, follow_redirects=False, limits=httpx.Limits(max_connections=12))
        self.cache = OrderedDict()
        self.pending = {}
        self.retry_after = OrderedDict()
        self.limit = asyncio.Semaphore(8)

    async def get(self, url, ttl=25, asset=False):
        now = time.time()
        cached = self.cache.get(url)
        if cached and now < cached[0] + ttl:
            return cached[1], cached[0], False
        if now < self.retry_after.get(url, 0):
            if cached:
                return cached[1], cached[0], True
            raise ValueError('Provider retry delayed')
        if url not in self.pending:
            self.pending[url] = asyncio.create_task(self.fetch(url, cached, asset))
        return await asyncio.shield(self.pending[url])

    async def fetch(self, url, cached, asset):
        try:
            async with self.limit:
                response = await self.client.get(url)
                response.raise_for_status()
                if asset:
                    kind = response.headers.get('content-type', '').split(';')[0]
                    if kind not in ('image/png', 'image/jpeg', 'image/webp', 'image/gif') or len(response.content) > 2_000_000:
                        raise ValueError('Unexpected image')
                    value = (response.content, kind)
                else:
                    value = response.json()
                    if not isinstance(value, dict) or value.get('error') or value.get('status') == 'error':
                        raise ValueError('Unexpected provider response')
                    if '/scoreboard?' in url and not isinstance(value.get('events'), list):
                        raise ValueError('Missing scoreboard events')
                    if '/summary?' in url and not isinstance(value.get('header'), dict):
                        raise ValueError('Missing game header')
                    value = clean(value)
            self.retry_after.pop(url, None)
            stamp = time.time()
            self.cache[url] = (stamp, value)
            self.cache.move_to_end(url)
            while len(self.cache) > 384:
                self.cache.popitem(last=False)
            return value, stamp, False
        except (httpx.HTTPError, ValueError):
            self.retry_after[url] = time.time() + 30
            self.retry_after.move_to_end(url)
            while len(self.retry_after) > 384:
                self.retry_after.popitem(last=False)
            if cached:
                return cached[1], cached[0], True
            raise
        finally:
            self.pending.pop(url, None)

    async def data(self, league, endpoint, query='', ttl=25, api='site/v2'):
        path = LEAGUES[league][0]
        value, stamp, stale = await self.get(f'{BASE}{api}/sports/{path}/{endpoint}{query}', ttl)
        return {'data': value, 'updated': datetime.fromtimestamp(stamp, timezone.utc).isoformat(), 'stale': stale}


def clean(value):
    """Strip betting payloads and rewrite trusted logo and headshot URLs to local assets."""
    if isinstance(value, list):
        return [clean(item) for item in value]
    if isinstance(value, dict):
        result = {key: clean(item) for key, item in value.items()
                  if key.lower() not in {'odds', 'pickcenter', 'againstthespread', 'links', 'videos', 'advertisements', 'article', 'news'}}
        # Injury reports may identify the athlete only through a profile URL.
        athlete = value.get('athlete')
        if isinstance(athlete, dict) and not athlete.get('id'):
            links = athlete.get('links')
            if isinstance(links, list):
                for link in links:
                    if not isinstance(link, dict):
                        continue
                    match = re.match(r'https://www\.espn\.com/[^/]+/player/_/id/(\d+)(?:/|$)',
                                     str(link.get('href', '')))
                    if match:
                        result['athlete']['id'] = match[1]
                        break
        return result
    if isinstance(value, str) and value.startswith((ASSETS + '/i/teamlogos/', ASSETS + '/i/headshots/')):
        return '/api/logo' + urlsplit(value).path
    return value
