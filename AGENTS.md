# Agent guidelines

Read [README.md](README.md) first, including its Development philosophy section. Then read the code that a change affects and follow its existing architecture and style.

## Architecture

- `alanix_sports/provider.py`: fetches and normalizes ESPN JSON, with a bounded in-memory cache.
- `alanix_sports/app.py`: FastAPI routes, static file serving and the command-line entry point.
- `alanix_sports/static/`: framework-free frontend and PWA shell. The service worker does not cache score API responses.
- `tests/test_app.py`: pytest suite.
- `package.nix`, `module.nix`, `flake.nix`: Nix package, NixOS module and flake.

## Development

```sh
nix develop
python -m pytest
nix run .            # http://localhost:8585
nix build            # check that the package still builds
```

Without Nix: `pip install -e . pytest` and `python -m pytest`.

## Working rules

- Keep changes small and focused. Avoid unrelated refactoring and speculative functionality.
- Prefer the standard library and existing dependencies. Add a dependency only when it clearly removes more complexity than it adds.
- Expect upstream data to be missing, malformed or unavailable. Degrade gracefully instead of failing.
- Do not add tracking, accounts, browser requests to ESPN, or references to personal hosts, domains or credentials.
- Keep Nix packaging and deployment declarative.
- Add or update tests for behavior changes and run them before finishing.
- Update README.md when user-facing behavior changes. Do not duplicate it here.
