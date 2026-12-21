import argparse
import asyncio
import re
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .provider import ASSETS, LEAGUES, Provider

STATIC = Path(__file__).parent / 'static'


@asynccontextmanager
async def lifespan(app):
    app.state.provider = Provider()
    try:
        yield
    finally:
        await app.state.provider.client.aclose()


app = FastAPI(title='Alanix Sports', lifespan=lifespan, docs_url=None, redoc_url=None)
app.mount('/static', StaticFiles(directory=STATIC), name='static')


@app.middleware('http')
async def headers(request, call_next):
    response = await call_next(request)
    response.headers['Content-Security-Policy'] = "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    path = request.url.path
    if path.startswith('/static/') or (path.startswith('/api/') and not path.startswith('/api/logo/')):
        # Nix store assets have epoch timestamps; prevent long heuristic browser caches.
        response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/health')
async def health():
    return {'status': 'ok'}


async def data(league, endpoint, query='', ttl=25, api='site/v2'):
    if league not in LEAGUES:
        raise HTTPException(404, 'Unknown league')
    try:
        return await app.state.provider.data(league, endpoint, query, ttl, api)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, 'Sports data temporarily unavailable')


@app.get('/api/{league}/scoreboard')
async def scoreboard(league: str, start: date, end: date | None = None):
    if league not in LEAGUES:
        raise HTTPException(404, 'Unknown league')
    end = end or start
    if not 0 <= (end - start).days <= 8:
        raise HTTPException(400, 'Date range must be at most nine days')
    group = LEAGUES[league][2]
    async def daily(day):
        query = f'?dates={day:%Y%m%d}&limit=1000' + (f'&groups={group}' if group else '')
        return await data(league, 'scoreboard', query)
    results = await asyncio.gather(*(daily(start + timedelta(days=i)) for i in range((end - start).days + 1)))
    events = {str(event['id']): event for result in results for event in result['data'].get('events', [])
              if isinstance(event, dict) and 'id' in event}
    return {'data': {'events': list(events.values())},
            'updated': min(result['updated'] for result in results),
            'stale': any(result['stale'] for result in results)}


@app.get('/api/{league}/game/{event}')
async def game(league: str, event: int):
    return await data(league, 'summary', f'?event={event}')


@app.get('/api/{league}/teams')
async def teams(league: str):
    return await data(league, 'teams', '?limit=1000', 3600)


@app.get('/api/{league}/team/{team}')
async def team_schedule(league: str, team: int):
    return await data(league, f'teams/{team}/schedule', '', 300)


TEAM_PARTS = {'info': '', 'roster': '/roster', 'statistics': '/statistics', 'leaders': '/athletes/statistics'}


@app.get('/api/{league}/team/{team}/{part}')
async def team_part(league: str, team: int, part: str):
    if part not in TEAM_PARTS:
        raise HTTPException(404)
    return await data(league, f'teams/{team}{TEAM_PARTS[part]}', '', 600)


ATHLETE_PARTS = {'bio': '', 'stats': '/stats', 'gamelog': '/gamelog', 'splits': '/splits'}


@app.get('/api/{league}/athlete/{athlete}/{part}')
async def athlete(league: str, athlete: int, part: str):
    if part not in ATHLETE_PARTS:
        raise HTTPException(404)
    return await data(league, f'athletes/{athlete}{ATHLETE_PARTS[part]}', '', 600, 'common/v3')


@app.get('/api/{league}/injuries')
async def injuries(league: str):
    return await data(league, 'injuries', '', 600)


@app.get('/api/{league}/rankings')
async def rankings(league: str):
    return await data(league, 'rankings', '', 1800)


@app.get('/api/{league}/standings')
async def standings(league: str, level: int | None = Query(None, ge=1, le=3)):
    return await data(league, 'standings', f'?level={level}' if level else '', 300, 'v2')


@app.get('/api/{league}/leaders')
async def leaders(league: str):
    return await data(league, 'leaders', '', 1800, 'site/v3')


@app.get('/api/{league}/stats')
async def player_stats(league: str, sort: str = Query(..., pattern=r'^[a-zA-Z]+\.[a-zA-Z0-9_]+:(asc|desc)$'),
                       page: int = Query(1, ge=1, le=200)):
    return await data(league, 'statistics/byathlete', f'?limit=50&page={page}&sort={sort}', 1800, 'common/v3')


@app.get('/api/logo/{path:path}')
async def logo(path: str):
    if not re.fullmatch(r'i/(teamlogos|headshots)/[a-zA-Z0-9_/-]+\.(png|jpg|webp|gif)', path):
        raise HTTPException(404)
    try:
        (body, kind), _, _ = await app.state.provider.get(f'{ASSETS}/{path}', 86400, asset=True)
        return Response(body, media_type=kind, headers={'Cache-Control': 'public, max-age=86400'})
    except (httpx.HTTPError, ValueError):
        raise HTTPException(404)


@app.get('/sw.js')
async def worker():
    return FileResponse(STATIC / 'sw.js', media_type='application/javascript', headers={'Cache-Control': 'no-cache'})


SECTIONS = {'', 'scores', 'schedule', 'standings', 'stats', 'teams', 'rankings'}


@app.get('/')
@app.get('/tv')
async def index():
    return FileResponse(STATIC / 'index.html', headers={'Cache-Control': 'no-cache'})


@app.get('/game/{league}/{id}')
@app.get('/team/{league}/{id}')
@app.get('/player/{league}/{id}')
async def detail_page(league: str, id: int):
    if league not in LEAGUES or id <= 0:
        raise HTTPException(404)
    return await index()


@app.get('/{league}')
@app.get('/{league}/{section}')
async def league_page(league: str, section: str = ''):
    if league not in LEAGUES or section not in SECTIONS or (section == 'rankings' and league not in ('cfb', 'cbb')):
        raise HTTPException(404)
    return await index()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8585)
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, access_log=False)


if __name__ == "__main__":
    main()
