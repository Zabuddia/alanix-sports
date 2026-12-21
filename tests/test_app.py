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


def test_clean():
    assert clean({'odds': [1], 'logo': 'https://a.espncdn.com/i/teamlogos/nfl/500/sea.png'}) == {'logo': '/api/logo/i/teamlogos/nfl/500/sea.png'}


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
