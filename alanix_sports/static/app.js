"use strict";
const $ = (id) => document.getElementById(id),
  content = $("content"),
  status = $("status");
const leagues = {
  cfb: "College football",
  cbb: "College basketball",
  nfl: "NFL",
  nba: "NBA",
};
const prefs = JSON.parse(localStorage.getItem("alanix-prefs") || "{}");
let league = prefs.league || "all",
  view = "scores",
  selectedTab = "Overview",
  timer,
  generation = 0,
  favorites = new Set(prefs.favorites || []);
const save = () =>
  localStorage.setItem(
    "alanix-prefs",
    JSON.stringify({ ...prefs, league, favorites: [...favorites] }),
  );
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const arr = (v) => (Array.isArray(v) ? v : []);
const text = (v) => esc(v ?? "—");
const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (s, n) => {
  const d = new Date(s + "T12:00:00");
  d.setDate(d.getDate() + n);
  return localDate(d);
};
const when = (d) =>
  d && Number.isFinite(Date.parse(d))
    ? new Date(d).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Time TBD";
const logo = (t) => {
  const url = t?.logo || t?.logos?.[0]?.href;
  return typeof url === "string" && url.startsWith("/api/logo/")
    ? `<img class="teamlogo" src="${esc(url)}" alt="" loading="lazy">`
    : `<span class="teamlogo" aria-hidden="true"></span>`;
};
const key = (l, t) => `${l}:${t?.id}`;
const star = (l, t) =>
  `<button class="favorite" data-favorite="${esc(key(l, t))}" aria-label="Favorite ${esc(t?.displayName)}" aria-pressed="${favorites.has(key(l, t))}">${favorites.has(key(l, t)) ? "★" : "☆"}</button>`;
const teamName = (t) =>
  t?.shortDisplayName || t?.displayName || t?.name || "Team";
function table(headers, rows) {
  return rows.length
    ? `<div class="tablewrap"><table><thead><tr>${headers.map((x) => `<th>${text(x)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${text(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : "";
}
async function api(path) {
  const r = await fetch("/api/" + path);
  if (!r.ok) throw Error("Sports data unavailable");
  return r.json();
}
function stamp(results) {
  const ok = results.filter(Boolean);
  status.textContent = ok.length
    ? `${ok.some((x) => x.stale) ? "Cached data · " : ""}Updated ${new Date(Math.min(...ok.map((x) => Date.parse(x.updated)))).toLocaleString()}`
    : "";
}
function comp(e) {
  return e?.competitions?.[0] || {};
}
function broadcasts(c) {
  return [
    ...new Set(
      [
        ...arr(c.broadcasts).flatMap((x) => arr(x.names)),
        ...arr(c.geoBroadcasts).map((x) => x.media?.shortName),
        c.broadcast,
      ].filter(Boolean),
    ),
  ].join(" · ");
}
function card(e, l) {
  const c = comp(e),
    s = c.status || e.status || {},
    type = s.type || {},
    teams = arr(c.competitors)
      .slice()
      .sort((a, b) => (a.homeAway === "away" ? -1 : 1)),
    sit = c.situation || {};
  return `<a class="card" href="/game/${l}/${esc(e.id)}"><div class="card-head"><span>${leagues[l]}</span><span class="${type.state === "in" ? "live" : ""}">${text(type.name === "STATUS_SCHEDULED" ? when(e.date) : type.shortDetail || type.description)}</span></div>${teams.map((t) => `<div class="teamline">${logo(t.team)}<div class="teamname">${t.curatedRank?.current && t.curatedRank.current <= 25 ? `<span class="muted">${t.curatedRank.current}</span> ` : ""}${text(teamName(t.team))}<small>${text(t.team?.abbreviation)} · ${text(t.homeAway)} ${esc(t.records?.[0]?.summary || "")}${String(sit.possession) === String(t.team?.id) ? " · ● possession" : ""}</small></div><span class="score">${type.state === "pre" ? "" : text(t.score?.displayValue ?? t.score)}</span></div>`).join("")}<div class="broadcast">${esc([broadcasts(c), sit.downDistanceText, c.venue?.fullName].filter(Boolean).join(" · ") || "Broadcast TBD")}</div></a>`;
}
function nav() {
  $("leagues").innerHTML = Object.entries({ all: "All sports", ...leagues })
    .map(
      ([id, label]) =>
        `<button data-league="${id}" aria-pressed="${league === id}">${label}</button>`,
    )
    .join("");
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === view));
  $("dates").hidden = view !== "scores";
  $("filters").hidden = view !== "scores";
  $("controls").hidden = location.pathname !== "/";
  $("week").disabled = !["cfb", "nfl"].includes(league);
}
async function scores() {
  const start = $("date").value,
    weekly = $("week").checked && !$("week").disabled,
    end = weekly ? day(start, 6) : start;
  const list = league === "all" ? Object.keys(leagues) : [league];
  const result = await Promise.all(
    list.map(async (l) => {
      try {
        return [
          l,
          await api(
            `${l}/scoreboard?start=${day(start, -1)}&end=${day(end, 1)}`,
          ),
        ];
      } catch {
        return [l, null];
      }
    }),
  );
  let games = [],
    groups = new Map();
  await Promise.all(
    list
      .filter((l) => l === "cfb" || l === "cbb")
      .map(async (l) => {
        try {
          const r = await api(`${l}/standings`);
          for (const g of arr(r.data.children))
            groups.set(`${l}:${g.id}`, `${leagues[l]} · ${g.name}`);
        } catch {
          /* Scores remain available independently of standings. */
        }
      }),
  );
  for (const [l, r] of result) {
    if (!r) continue;
    for (const e of arr(r.data.events)) {
      const d = localDate(new Date(e.date));
      if (d >= start && d <= end) games.push([l, e]);
    }
  }
  const f = $("filter").value,
    conf =
      $("conference").value ||
      sessionStorage.getItem("alanix-conference") ||
      "";
  $("conference").innerHTML =
    '<option value="">All conferences</option>' +
    [...groups]
      .filter(([id, name]) => name)
      .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`)
      .join("");
  $("conference").value = groups.has(conf) ? conf : "";
  sessionStorage.setItem("alanix-conference", $("conference").value);
  if (result.every((x) => !x[1])) throw Error("No leagues available");
  let filtered = games.filter(([l, e]) => {
    const c = comp(e),
      teams = arr(c.competitors),
      state = c.status?.type?.state;
    return (
      (f === "all" ||
        f === state ||
        (f === "favorites" &&
          teams.some((t) => favorites.has(key(l, t.team)))) ||
        (f === "top" && teams.some((t) => t.curatedRank?.current <= 25))) &&
      (!groups.has(conf) ||
        teams.some((t) => `${l}:${t.team?.conferenceId}` === conf))
    );
  });
  filtered.sort(
    (a, b) =>
      Number(
        arr(comp(b[1]).competitors).some((t) =>
          favorites.has(key(b[0], t.team)),
        ),
      ) -
        Number(
          arr(comp(a[1]).competitors).some((t) =>
            favorites.has(key(a[0], t.team)),
          ),
        ) || String(a[1].date).localeCompare(String(b[1].date)),
  );
  return {
    html: `<h1>${weekly ? "Week of " : ""}${new Date(start + "T12:00").toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</h1>${result.some((x) => !x[1]) ? '<p class="muted">Some leagues are temporarily unavailable.</p>' : ""}<div class="grid">${filtered.map(([l, e]) => card(e, l)).join("")}</div>${filtered.length ? "" : '<p class="panel">No games match these filters.</p>'}`,
    results: result.map((x) => x[1]),
    live: games.some(([, e]) => comp(e).status?.type?.state === "in"),
  };
}
function box(d) {
  return arr(d.boxscore?.players)
    .map(
      (t) =>
        `<section class="panel"><h2>${text(teamName(t.team))}</h2>${arr(
          t.statistics,
        )
          .map((s) => {
            const headers = ["Player", ...arr(s.labels || s.names || s.keys)];
            const rows = arr(s.athletes);
            const split = rows.some((a) => typeof a.starter === "boolean");
            const render = (players) =>
              table(
                headers,
                players.map((a) => [a.athlete?.displayName, ...arr(a.stats)]),
              );
            return `<h3>${text(s.text || s.name || "Player statistics")}</h3>${split ? "<p>Starters</p>" + render(rows.filter((a) => a.starter)) + "<p>Bench</p>" + render(rows.filter((a) => !a.starter)) : render(rows)}${s.totals ? table(headers, [["Team totals", ...s.totals]]) : ""}`;
          })
          .join("")}</section>`,
    )
    .join("");
}
function stats(d) {
  return arr(d.boxscore?.teams)
    .map(
      (t) =>
        `<section class="panel"><h2>${text(teamName(t.team))}</h2>${table(
          ["Statistic", "Value"],
          arr(t.statistics).map((s) => [s.label || s.name, s.displayValue]),
        )}</section>`,
    )
    .join("");
}
function plays(d) {
  return arr(d.plays).length
    ? arr(d.plays)
    : arr(d.drives?.previous)
        .flatMap((x) => arr(x.plays))
        .concat(arr(d.drives?.current?.plays));
}
function playList(p) {
  return p
    .map(
      (x) =>
        `<div class="play ${x.scoringPlay ? "scoring" : ""}"><span class="muted">Period ${text(x.period?.number)} · ${text(x.clock?.displayValue)} ${x.scoringPlay ? ` · ${text(x.awayScore)}–${text(x.homeScore)}` : ""}</span><div>${text(x.text || x.shortText)}</div></div>`,
    )
    .join("");
}
function basketballDetails(d, p, teams) {
  const c = comp(d.header);
  const live = c.status?.type?.state === "in";
  const liveRows =
    live && c.timeoutsAvailable
      ? teams.map((t) => [
          teamName(t.team),
          t.fouls?.teamFoulsCurrent,
          t.timeoutsRemaining,
          t.possession === true ? "Yes" : "",
        ])
      : [];
  const shots = p.filter(
    (x) =>
      x.shootingPlay &&
      !String(x.text).toLowerCase().includes("free throw") &&
      Number.isFinite(x.coordinate?.x) &&
      Number.isFinite(x.coordinate?.y) &&
      x.coordinate.x >= 0 &&
      x.coordinate.x <= 50 &&
      x.coordinate.y >= 0 &&
      x.coordinate.y <= 47,
  );
  return (
    (liveRows.length
      ? `<section class="panel"><h2>Current team situation</h2>${table(["Team", "Period fouls", "Timeouts remaining", "Possession"], liveRows)}</section>`
      : "") +
    (c.shotChartAvailable && shots.length
      ? `<section class="panel"><h2>Shot locations</h2><p class="muted">Provider half-court coordinates · filled: made · hollow: missed</p><div class="grid">${teams
          .map(
            (t) =>
              `<div><h3>${text(teamName(t.team))}</h3><svg class="shot-chart" viewBox="-1 -1 52 49" role="img" aria-label="${esc(teamName(t.team))} shot locations"><rect x="0" y="0" width="50" height="47" fill="none" stroke="currentColor" stroke-width=".3"/><circle cx="25" cy="1" r=".7" fill="none" stroke="currentColor" stroke-width=".25"/>${shots
                .filter((x) => String(x.team?.id) === String(t.team?.id))
                .map(
                  (x) =>
                    `<circle cx="${x.coordinate.x}" cy="${x.coordinate.y}" r=".65" class="${x.scoringPlay ? "shot-made" : "shot-missed"}"/>`,
                )
                .join("")}</svg></div>`,
          )
          .join("")}</div></section>`
      : "")
  );
}
function scoreProgression(p, teams) {
  const samples = p.filter(
    (x) => Number.isFinite(x.homeScore) && Number.isFinite(x.awayScore),
  );
  if (samples.length < 2) return "";
  const max = Math.max(
    1,
    ...samples.map((x) => Math.max(x.homeScore, x.awayScore)),
  );
  const points = (side) =>
    samples
      .map(
        (x, i) =>
          `${(i * 300) / (samples.length - 1)},${100 - (x[side] * 100) / max}`,
      )
      .join(" ");
  return `<section class="panel"><h2>Score progression</h2><svg class="chart" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Score progression by play"><polyline points="${points("homeScore")}"/><polyline class="away-line" points="${points("awayScore")}"/></svg><p class="muted">${text(teamName(teams.find((t) => t.homeAway === "home")?.team))} (solid) · ${text(teamName(teams.find((t) => t.homeAway === "away")?.team))} (dashed)</p></section>`;
}
function fieldPosition(d, p, teams) {
  const pos = p.at(-1)?.end;
  if (
    comp(d.header).status?.type?.state !== "in" ||
    !pos ||
    ![1, 2, 3, 4].includes(pos.down) ||
    !Number.isFinite(pos.yardsToEndzone) ||
    pos.yardsToEndzone < 0 ||
    pos.yardsToEndzone > 100 ||
    !Number.isFinite(pos.distance) ||
    pos.distance < 0
  )
    return "";
  const ball = 100 - pos.yardsToEndzone;
  const marker = Math.min(100, ball + pos.distance);
  const team = teams.find((t) => String(t.team?.id) === String(pos.team?.id));
  return `<section class="panel"><h2>Field position</h2><p>${text(teamName(team?.team))} · Down ${pos.down} &amp; ${pos.distance} · ${pos.yardsToEndzone} yards to goal</p><svg class="field-chart" viewBox="0 0 120 36" role="img" aria-label="Ball position relative to offensive goal"><rect width="120" height="36" rx="2" fill="#226844"/>${Array.from({ length: 11 }, (_, i) => `<line x1="${10 + i * 10}" y1="0" x2="${10 + i * 10}" y2="36" stroke="#bad9bb" stroke-width=".4"/>`).join("")}<line x1="${10 + marker}" y1="0" x2="${10 + marker}" y2="36" stroke="#f5d35c" stroke-width="1.2"/><line x1="${10 + ball}" y1="0" x2="${10 + ball}" y2="36" stroke="white" stroke-width="1.2"/><circle cx="${10 + ball}" cy="18" r="2" fill="white"/></svg><p class="muted">White: ball · Yellow: first down · Offense moves right</p></section>`;
}
function probability(d, teams) {
  const p = arr(d.winprobability).filter(
    (x) =>
      typeof x.homeWinPercentage === "number" &&
      x.homeWinPercentage >= 0 &&
      x.homeWinPercentage <= 1,
  );
  const home = teams.find((t) => t.homeAway === "home"),
    away = teams.find((t) => t.homeAway === "away");
  if (!p.length) {
    if (comp(d.header).status?.type?.state !== "pre") return "";
    const predictions = [home, away].map((t) => {
      const entry = [d.predictor?.homeTeam, d.predictor?.awayTeam].find(
        (x) => x && String(x.id) === String(t?.team?.id),
      );
      return [t, Number(entry?.gameProjection)];
    });
    if (!predictions.every(([, n]) => Number.isFinite(n) && n >= 0 && n <= 100))
      return "";
    return `<section class="panel"><h2>Pregame matchup predictor</h2><p>${predictions.map(([t, n]) => `${text(teamName(t.team))} ${n}%`).join(" · ")}</p></section>`;
  }
  const last = p.at(-1),
    h = last.homeWinPercentage,
    a = 1 - h - (last.tiePercentage || 0);
  return `<section class="panel"><h2>${comp(d.header).status?.type?.state === "post" ? "Final win probability history" : "Live win probability"}</h2><p>${text(teamName(home?.team))} ${Math.round(h * 100)}% · ${text(teamName(away?.team))} ${Math.round(a * 100)}%${last.tiePercentage ? " · Tie " + Math.round(last.tiePercentage * 100) + "%" : ""}</p><svg class="chart" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Historical home team win probability"><line x1="0" y1="50" x2="300" y2="50"/><polyline points="${p.map((x, i) => `${(i * 300) / Math.max(1, p.length - 1)},${100 - x.homeWinPercentage * 100}`).join(" ")}"/></svg><p class="muted">Home team probability · 0–100% · chronological provider samples</p></section>`;
}
async function game(l, id) {
  const r = await api(`${l}/game/${id}`),
    d = r.data,
    c = comp(d.header),
    ts = arr(c.competitors),
    p = plays(d),
    tabs = [
      "Overview",
      ...(arr(d.boxscore?.players).length ? ["Box Score"] : []),
      ...(arr(d.boxscore?.teams).length ? ["Team Stats"] : []),
      ...(p.length ? ["Play-by-Play", "Gamecast"] : []),
    ];
  if (!tabs.includes(selectedTab)) selectedTab = "Overview";
  const periods = [...new Set(p.map((x) => x.period?.number).filter(Boolean))];
  let detail = "";
  if (selectedTab === "Box Score") detail = box(d);
  else if (selectedTab === "Team Stats") detail = stats(d);
  else if (selectedTab === "Play-by-Play")
    detail = `<div class="toolbar"><select id="period"><option value="">All periods</option>${periods.map((x) => `<option>${x}</option>`).join("")}</select><label><input type="checkbox" id="scoring"> Scoring plays only</label></div><section class="panel" id="plays">${playList(p.slice().reverse())}</section>`;
  else if (selectedTab === "Gamecast") {
    const drive = d.drives?.current || arr(d.drives?.previous).at(-1);
    detail =
      probability(d, ts) +
      (["cfb", "nfl"].includes(l)
        ? fieldPosition(d, p, ts)
        : scoreProgression(p, ts) + basketballDetails(d, p, ts)) +
      `<section class="panel"><h2>Recent plays</h2>${playList(p.slice(-12).reverse())}</section>` +
      (drive
        ? `<section class="panel"><h2>Drive</h2>${text(drive.description)} · ${text(drive.result)} · ${text(drive.yards)} yards</section>`
        : "");
  } else
    detail = `<section class="panel"><h2>Game information</h2><p>${text(d.gameInfo?.venue?.fullName)} ${esc(d.gameInfo?.attendance ? " · Attendance " + d.gameInfo.attendance : "")}</p><p>${esc(
      [...arr(d.broadcasts), ...arr(c.broadcasts)]
        .map((b) => b.media?.shortName || b.name || b.station)
        .filter(Boolean)
        .join(" · "),
    )}</p>${table(
      [
        "Team",
        ...Array.from(
          { length: Math.max(0, ...ts.map((t) => arr(t.linescores).length)) },
          (_, i) => i + 1,
        ),
        "Total",
      ],
      ts.map((t) => [
        teamName(t.team),
        ...arr(t.linescores).map((x) => x.displayValue ?? x.value),
        t.score,
      ]),
    )}</section>${probability(d, ts)}${arr(d.scoringPlays).length ? `<section class="panel"><h2>Scoring summary</h2>${playList(d.scoringPlays)}</section>` : ""}${arr(
      d.leaders,
    )
      .map(
        (t) =>
          `<section class="panel"><h3>${text(teamName(t.team))} leaders</h3>${arr(
            t.leaders,
          )
            .map(
              (x) =>
                `<p>${text(x.displayName || x.name)} · ${arr(x.leaders)
                  .map(
                    (y) =>
                      `${text(y.athlete?.displayName)} ${text(y.displayValue)}`,
                  )
                  .join(", ")}</p>`,
            )
            .join("")}</section>`,
      )
      .join("")}`;
  return {
    html: `<a href="/">‹ Scores</a><h1>${text(d.header?.shortName || ts.map((t) => teamName(t.team)).join(" vs "))}</h1><section class="panel"><div class="card-head"><span>${leagues[l]}</span><span>${text(c.status?.type?.shortDetail || when(c.date))}</span></div>${ts.map((t) => `<div class="teamline">${logo(t.team)}<a class="teamname" href="/team/${l}/${esc(t.team?.id)}">${text(teamName(t.team))}<small>${text(t.homeAway)} ${esc(t.record?.[0]?.summary || "")}</small></a>${star(l, t.team)}<span class="score">${text(t.score)}</span></div>`).join("")}</section><div class="tabs">${tabs.map((t) => `<button data-tab="${t}" aria-pressed="${selectedTab === t}">${t}</button>`).join("")}</div>${detail}`,
    results: [r],
    live: c.status?.type?.state === "in",
    plays: p,
  };
}
async function directory() {
  const list =
      view === "rankings"
        ? league === "all"
          ? ["cfb", "cbb"]
          : [league].filter((l) => l === "cfb" || l === "cbb")
        : league === "all"
          ? Object.keys(leagues)
          : [league],
    rs = await Promise.all(
      list.map(async (l) => {
        try {
          return [
            l,
            await api(
              `${l}/${view === "teams" && l === "cfb" ? "standings" : view}`,
            ),
          ];
        } catch {
          return [l, null];
        }
      }),
    );
  let html =
    "<h1>" +
    { teams: "Teams", rankings: "College rankings", standings: "Standings" }[
      view
    ] +
    "</h1>";
  if (!list.length)
    html += `<p class="panel">College rankings are available for college leagues.</p>`;
  if (view === "teams")
    html +=
      '<input id="search" placeholder="Search teams" aria-label="Search teams">';
  for (const [l, r] of rs) {
    if (!r) {
      html += `<p class="panel">${leagues[l]} data is temporarily unavailable.</p>`;
      continue;
    }
    let d = r.data;
    html += `<h2>${leagues[l]}</h2>`;
    if (view === "teams") {
      const entries = (group) =>
        arr(group.standings?.entries).length
          ? arr(group.standings.entries)
          : arr(group.children).flatMap(entries);
      const teams = (
        l === "cfb" ? entries(d) : arr(d.sports?.[0]?.leagues?.[0]?.teams)
      )
        .map((x) => x.team)
        .filter(Boolean)
        .sort(
          (a, b) =>
            Number(favorites.has(key(l, b))) -
              Number(favorites.has(key(l, a))) ||
            String(a.displayName).localeCompare(String(b.displayName)),
        );
      html +=
        '<div class="grid">' +
        teams
          .map(
            (t) =>
              `<div class="card team-row" data-search="${esc((t.displayName || "").toLowerCase())}">${logo(t)}<a href="/team/${l}/${esc(t.id)}">${text(t.displayName)}</a>${star(l, t)}</div>`,
          )
          .join("") +
        "</div>";
    } else if (view === "rankings") {
      html += arr(d.rankings)
        .map(
          (rank) =>
            `<section class="panel"><h3>${text(rank.name)}</h3>${table(
              ["Rank", "Team", "Record", "Points"],
              arr(rank.ranks).map((t) => [
                t.current,
                t.team?.displayName,
                t.recordSummary,
                t.points,
              ]),
            )}</section>`,
        )
        .join("");
    } else {
      const walk = (g) =>
        arr(g.standings?.entries).length
          ? `<section class="panel"><h3>${text(g.name)}</h3>${table(
              ["Team", "W", "L", "Win %"],
              arr(g.standings.entries).map((e) => [
                e.team?.displayName,
                ...["wins", "losses", "winPercent"].map(
                  (n) => arr(e.stats).find((s) => s.name === n)?.displayValue,
                ),
              ]),
            )}</section>`
          : arr(g.children).map(walk).join("");
      html += walk(d);
    }
  }
  return { html, results: rs.map((x) => x[1]) };
}
async function team(l, id) {
  const r = await api(`${l}/team/${id}`),
    d = r.data;
  return {
    html: `<a href="/">‹ Scores</a><h1>${logo(d.team)} ${text(d.team?.displayName)} ${star(l, d.team)}</h1><p class="muted">${[d.team?.recordSummary, d.team?.standingSummary, d.team?.seasonSummary].filter(Boolean).map(esc).join(" · ")}</p><h2>Schedule</h2><div class="grid">${arr(
      d.events,
    )
      .map((e) => card(e, l))
      .join("")}</div>`,
    results: [r],
  };
}
async function render() {
  sessionStorage.setItem("alanix-date", $("date").value);
  sessionStorage.setItem("alanix-week", $("week").checked);
  clearTimeout(timer);
  const seq = ++generation;
  nav();
  try {
    const parts = location.pathname.split("/");
    const result =
      parts[1] === "game"
        ? await game(parts[2], parts[3])
        : parts[1] === "team"
          ? await team(parts[2], parts[3])
          : view === "scores"
            ? await scores()
            : await directory();
    if (seq !== generation) return;
    const oldPeriod = $("period")?.value,
      oldScoring = $("scoring")?.checked,
      oldSearch = $("search")?.value;
    const scroll = window.scrollY;
    content.innerHTML = result.html;
    window.scrollTo(0, scroll);
    stamp(result.results);
    if ($("period")) {
      $("period").value = oldPeriod || "";
      $("scoring").checked = !!oldScoring;
      const filter = () => {
        $("plays").innerHTML = playList(
          result.plays
            .filter(
              (x) =>
                (!$("period").value ||
                  String(x.period?.number) === $("period").value) &&
                (!$("scoring").checked || x.scoringPlay),
            )
            .reverse(),
        );
      };
      $("period").onchange = $("scoring").onchange = filter;
      filter();
    }
    if ($("search")) {
      $("search").value = oldSearch || "";
      $("search").oninput = () =>
        document
          .querySelectorAll("[data-search]")
          .forEach(
            (e) =>
              (e.hidden = !e.dataset.search.includes(
                $("search").value.toLowerCase(),
              )),
          );
      $("search").oninput();
    }
    if (!document.hidden && (view === "scores" || parts[1] === "game"))
      timer = setTimeout(render, result.live ? 25000 : 90000);
  } catch {
    if (seq !== generation) return;
    status.textContent = "Unable to update · check connection";
    if (!content.innerHTML)
      content.innerHTML =
        '<p class="panel">Sports data is temporarily unavailable. <button id="retry">Retry</button></p>';
    if ($("retry")) $("retry").onclick = render;
    if (!document.hidden) timer = setTimeout(render, 60000);
  }
}
$("date").value =
  sessionStorage.getItem("alanix-date") || localDate(new Date());
$("week").checked = sessionStorage.getItem("alanix-week") === "true";
$("filter").value = prefs.filter || "all";
$("theme").value = prefs.theme || "system";
document.documentElement.dataset.theme = $("theme").value;
$("theme").onchange = () => {
  prefs.theme = $("theme").value;
  document.documentElement.dataset.theme = prefs.theme;
  save();
};
$("prev").onclick = () => {
  $("date").value = day(
    $("date").value,
    $("week").checked && !$("week").disabled ? -7 : -1,
  );
  render();
};
$("next").onclick = () => {
  $("date").value = day(
    $("date").value,
    $("week").checked && !$("week").disabled ? 7 : 1,
  );
  render();
};
for (const id of ["date", "filter", "conference", "week"])
  $(id).onchange = () => {
    prefs.filter = $("filter").value;
    if (id === "conference")
      sessionStorage.setItem("alanix-conference", $("conference").value);
    save();
    render();
  };
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.league) {
    league = d.league;
    save();
    render();
  }
  if (d.view) {
    if (location.pathname !== "/") history.pushState({}, "", "/");
    view = d.view;
    render();
  }
  if (d.day !== undefined) {
    $("date").value = day(localDate(new Date()), Number(d.day));
    render();
  }
  if (d.tab) {
    selectedTab = d.tab;
    render();
  }
  if (d.favorite) {
    favorites.has(d.favorite)
      ? favorites.delete(d.favorite)
      : favorites.add(d.favorite);
    save();
    b.textContent = favorites.has(d.favorite) ? "★" : "☆";
    b.setAttribute("aria-pressed", favorites.has(d.favorite));
  }
});
window.addEventListener("popstate", render);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) clearTimeout(timer);
  else render();
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
render();
