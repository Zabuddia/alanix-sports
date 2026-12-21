from fastapi.testclient import TestClient
import httpx
from alanix_sports.app import app
from alanix_sports.provider import Provider, clean
import asyncio


def test_routes():
    with TestClient(app) as client:
        assert client.get('/health').json() == {'status': 'ok'}
        assert client.get('/static/app.js').headers['Cache-Control'] == 'no-store'
        assert client.get('/game/nfl/123').status_code == 200
        assert client.get('/api/unknown/scoreboard?start=2026-01-01').status_code == 404
        assert client.get('/api/nfl/scoreboard?start=2026-01-01&end=2026-02-01').status_code == 400
        assert client.get('/api/logo/evil.com').status_code == 404
        assert client.get('/nba').status_code == 200
        assert client.get('/cfb/standings').status_code == 200
        assert client.get('/nba/unknown').status_code == 404
        assert client.get('/unknown/scores').status_code == 404
        assert client.get('/api/nba/standings?level=4').status_code == 422
        assert client.get('/api/nba/stats?sort=x;y').status_code == 422
        assert client.get('/api/nba/stats?sort=offensive.avgPoints:desc&page=0').status_code == 422
        assert client.get('/player/nba/3945274').status_code == 200
        assert client.get('/player/unknown/42').status_code == 404
        assert client.get('/game/nba/0').status_code == 404
        assert client.get('/nba/rankings').status_code == 404
        assert client.get('/tv').status_code == 200
        assert client.get('/api/nba/team/13/unknown').status_code == 404
        assert client.get('/api/nba/athlete/1/unknown').status_code == 404
        assert client.get('/api/logo/i/headshots/../x.png').status_code == 404


def test_clean():
    assert clean({'odds': [1], 'logo': 'https://a.espncdn.com/i/teamlogos/nfl/500/sea.png'}) == {'logo': '/api/logo/i/teamlogos/nfl/500/sea.png'}
    assert clean('https://a.espncdn.com/i/headshots/nba/players/full/1.png') == '/api/logo/i/headshots/nba/players/full/1.png'


def test_cache():
    async def run():
        calls = 0
        async def handler(request):
            nonlocal calls
            calls += 1
            await asyncio.sleep(.01)
            return httpx.Response(200 if calls == 1 else 503, json={'events': []})
        provider = Provider()
        await provider.client.aclose()
        provider.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        try:
            first, second = await asyncio.gather(provider.get('https://example.org'), provider.get('https://example.org'))
            assert first == second and calls == 1
            stale = await provider.get('https://example.org', ttl=0)
            assert stale[2] and stale[0] == first[0]
        finally:
            await provider.client.aclose()
    asyncio.run(run())


def test_malformed_scoreboard():
    async def run():
        provider = Provider()
        await provider.client.aclose()
        provider.client = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={'error': 'bad data'})))
        try:
            try:
                await provider.get('https://example.org/scoreboard?dates=20260101')
            except ValueError:
                assert not provider.cache
            else:
                raise AssertionError('Malformed response was accepted')
        finally:
            await provider.client.aclose()
    asyncio.run(run())


def test_provider_routes(monkeypatch):
    seen = []

    async def get(self, url, ttl=25, asset=False):
        seen.append(url)
        return {}, 0, False

    monkeypatch.setattr(Provider, 'get', get)
    with TestClient(app) as client:
        for path, upstream in [
            ('/api/nba/standings?level=2', 'v2/sports/basketball/nba/standings?level=2'),
            ('/api/nfl/team/12/roster', 'site/v2/sports/football/nfl/teams/12/roster'),
            ('/api/cbb/team/12/leaders', 'site/v2/sports/basketball/mens-college-basketball/teams/12/athletes/statistics'),
            ('/api/nba/athlete/42/gamelog', 'common/v3/sports/basketball/nba/athletes/42/gamelog'),
            ('/api/cfb/leaders', 'site/v3/sports/football/college-football/leaders'),
            ('/api/nba/stats?sort=offensive.avgPoints:desc&page=2',
             'common/v3/sports/basketball/nba/statistics/byathlete?limit=50&page=2&sort=offensive.avgPoints:desc'),
        ]:
            assert client.get(path).status_code == 200
            assert seen[-1] == 'https://site.api.espn.com/apis/' + upstream


def test_injury_player_id():
    injury = {'id': '99', 'athlete': {'displayName': 'Player', 'links': [
        {'href': 'https://www.espn.com/nba/player/_/id/42/player'}
    ]}}
    assert clean(injury) == {'id': '99', 'athlete': {'displayName': 'Player', 'id': '42'}}
    injury['athlete']['id'] = '43'
    assert clean(injury)['athlete']['id'] == '43'


def test_provider_error_payload():
    async def run():
        provider = Provider()
        await provider.client.aclose()
        provider.client = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(200, json={'error': 'unavailable'})))
        try:
            try:
                await provider.data('nba', 'leaders', api='site/v3')
            except ValueError:
                assert not provider.cache
            else:
                raise AssertionError('Provider error was accepted')
        finally:
            await provider.client.aclose()
    asyncio.run(run())
