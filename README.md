# Alanix Sports

A lightweight, self-hosted sports scoreboard and game information frontend, independent of ESPN. No accounts, ads, analytics, or browser requests to ESPN. Favorites and preferences stay in the browser.

![Alanix Sports scoreboard on desktop](docs/scoreboard.png)

## Supported leagues

NCAA FBS football, NCAA Division I men's basketball, NFL, NBA.

Each league has its own Home, Scores, Schedule, Standings, Stats and Teams pages, plus Rankings for college. Home shows today's games, favorite teams, a standings or rankings snapshot and stat leaders. Game lists prioritize live games, followed by upcoming and completed games, with favorites prioritized on Scores and calendar days kept in order on Schedule and On TV. Standings can be grouped by league, conference or division and sorted by any column. Stats shows category leaders and sortable player tables. Game pages show box scores, team statistics, broadcasts, play-by-play, win probability history, injuries and, for football, a drive chart; before kickoff or tip-off they show a preview with season statistics, recent results and the season series. Team pages show schedules, rosters, team statistics, leaders and injuries. Player pages show a bio, season and career statistics, a game log with a game-by-game chart, and splits. An On TV page lists the coming week's games on ABC, CBS, FOX and NBC across all leagues. Live data refreshes while the page is visible. The application uses a bounded in-memory cache and can show cached data during an upstream error. The offline PWA shell deliberately does not cache score API responses.

## Run with Nix

```sh
nix run .
nix develop
python -m pytest
```

Open http://localhost:8585. To change the listener, use `nix run . -- --host 127.0.0.1 --port 8080`.

## Other Linux distributions

With Python 3.11 or later, from the project directory:

```sh
python -m venv .venv
source .venv/bin/activate
pip install .
alanix-sports
```

For development, `pip install -e . pytest` and `python -m pytest`.

## NixOS

Add the project's flake as an input and import `inputs.alanix-sports.nixosModules.default` in your NixOS configuration.

```nix
services.alanix-sports = {
  enable = true;
  host = "127.0.0.1";
  port = 8585;
  openFirewall = false;
};
```

The optional `package` overrides the packaged application. The service runs with a dynamic unprivileged user and writes logs to journald. Use a trusted private network or reverse proxy; HTTPS enables browser PWA installation on remote hosts. `/health` checks application liveness.

## Data and limitations

The backend uses publicly reachable, unofficial ESPN JSON endpoints. ESPN is not affiliated with this project. Endpoints, coverage, field names and availability may change without notice. All game information is supplied by the provider. Broadcast coverage can be incomplete, and statistics, plays, rankings and probabilities depend on the league and game. Team logos and player headshots remain the property of their respective owners and are fetched on demand through the backend from the provider's image host. Data is cached in memory and does not survive a restart. The app has no separate data feed or archival database. Shot diagrams include only provider coordinates within the half-court region. Football field position is shown only for live plays with valid down, distance and yardage. A game may omit these fields entirely.

## Development philosophy

- Favor simplicity, modularity, declarative configuration, reproducibility, robustness and long-term maintainability. Follow KISS, DRY and YAGNI.
- Reuse mature FOSS projects and the standard library instead of reinventing them. Keep custom code, dependencies, abstractions and configuration options to a minimum.
- Readable code beats an artificially low line count.
- Preserve privacy and software freedom. The application must not depend on any personal infrastructure.
- Keep Nix packaging and deployment declarative.
- Handle upstream API failures gracefully.
- Make small, focused, tested changes. Avoid unrelated refactoring and speculative features.

Coding agents should also read [AGENTS.md](AGENTS.md).

## License

AGPL-3.0-only, see LICENSE. The license covers the application code, not third-party sports data or team marks.
