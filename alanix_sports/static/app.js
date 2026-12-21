"use strict";
const $ = (id) => document.getElementById(id),
  content = $("content"),
  status = $("status");
const leagues = {
  nba: "NBA",
  nfl: "NFL",
  cfb: "NCAAF",
  cbb: "NCAAM",
};
const college = (l) => l === "cfb" || l === "cbb";
const football = (l) => l === "cfb" || l === "nfl";
const sections = (l) => [
  ["", "Home"],
  ["scores", "Scores"],
  ["schedule", "Schedule"],
  ["standings", "Standings"],
  ["stats", "Stats"],
  ["teams", "Teams"],
  ...(college(l) ? [["rankings", "Rankings"]] : []),
];
// Pages: /{league}[/{section}], /{game,team,player}/{league}/{id} and /tv.
const parts = location.pathname.split("/").filter(Boolean),
  query = new URLSearchParams(location.search),
  detailPage = ["game", "team", "player"].includes(parts[0]),
  tvPage = parts[0] === "tv",
  league = detailPage ? parts[1] : tvPage ? undefined : parts[0],
  section = tvPage ? "tv" : detailPage ? parts[0] : parts[1] || "";
let prefs = {};
try {
  const stored = JSON.parse(localStorage.getItem("alanix-prefs") || "{}");
  if (stored && typeof stored === "object" && !Array.isArray(stored)) prefs = stored;
} catch {
  // Invalid preferences should not prevent the scoreboard from opening.
}
let selectedTab = "Overview",
  boxTeam = 0,
  standSort = null,
  charts = [],
  timer,
  generation = 0,
  favorites = new Set(Array.isArray(prefs.favorites) ? prefs.favorites : []);
const save = () =>
  localStorage.setItem(
    "alanix-prefs",
    JSON.stringify({ ...prefs, favorites: [...favorites] }),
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
// Rankings teams carry only location and name, not display names.
const teamName = (t) =>
  t?.shortDisplayName || t?.location || t?.displayName || t?.name || "Team";
const fullName = (t) =>
  t?.displayName ||
  [t?.location, t?.name].filter(Boolean).join(" ") ||
  teamName(t);
const playerLink = (l, a) => {
  const id = a?.id;
  return id
    ? `<a class="player" href="/player/${l}/${esc(id)}">${text(a.displayName || a.fullName)}</a>`
    : text(a?.displayName || a?.fullName);
};
const headshot = (a) => {
  const url = a?.headshot?.href;
  return typeof url === "string" && url.startsWith("/api/logo/")
    ? `<img class="headshot" src="${esc(url)}" alt="" loading="lazy">`
    : "";
};
const shortDate = (d) =>
  d && Number.isFinite(Date.parse(d))
    ? new Date(d).toLocaleDateString([], { month: "short", day: "numeric" })
    : "—";
const injuryStatus = (s) =>
  `<span class="status ${/out|reserve|suspen/i.test(s) ? "minus" : "warn"}">${text(s)}</span>`;
const injured = (list) => arr(list).filter((e) => !/^active$/i.test(e.status));
function injuryTable(l, list) {
  return table(
    ["Player", "Pos", "Status", "Est. return", "Details"],
    injured(list).map((e) => [
      { html: playerLink(l, e.athlete) },
      e.athlete?.position?.abbreviation,
      { html: injuryStatus(e.status) },
      e.details?.returnDate ? shortDate(e.details.returnDate + "T12:00") : "—",
      e.shortComment ||
        [e.details?.side, e.details?.type, e.details?.detail]
          .filter((x) => x && x !== "Not Specified")
          .join(" ") ||
        "—",
    ]),
    "injuries",
  );
}
// Line chart (300 x 100 viewBox) whose tips appear under the pointer.
function lineChart(values, tips, label, max, midline, min = 0) {
  const n = Math.max(1, values.length - 1),
    i = charts.push(tips) - 1;
  return `<div class="chart-wrap"><svg class="chart hover-chart" data-chart="${i}" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">${midline ? '<line x1="0" y1="50" x2="300" y2="50"/>' : ""}<polyline points="${values.map((v, j) => `${(j * 300) / n},${100 - ((v - min) * 100) / (max - min)}`).join(" ")}"/><line class="cursor" x1="0" y1="0" x2="0" y2="100" visibility="hidden"/></svg><div class="chart-tip" hidden></div></div>`;
}
function chartHover() {
  for (const svg of document.querySelectorAll(".hover-chart")) {
    const tips = charts[svg.dataset.chart] || [],
      tip = svg.parentElement.querySelector(".chart-tip"),
      cursor = svg.querySelector(".cursor"),
      last = Math.max(1, tips.length - 1);
    svg.onpointermove = svg.onpointerdown = (e) => {
      const box = svg.getBoundingClientRect(),
        f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
        i = Math.round(f * last);
      cursor.setAttribute("x1", (i * 300) / last);
      cursor.setAttribute("x2", (i * 300) / last);
      cursor.removeAttribute("visibility");
      tip.textContent = tips[Math.min(i, tips.length - 1)];
      tip.hidden = false;
      tip.style.left = `${(i / last) * 100}%`;
      tip.style.transform = `translateX(${f < 0.2 ? 0 : f > 0.8 ? -100 : -50}%)`;
    };
    svg.onpointerleave = () => {
      tip.hidden = true;
      cursor.setAttribute("visibility", "hidden");
    };
  }
}
// Drive positions arrive as "TEN 19"; convert to yards from the offense's goal.
function fromOwnGoal(spot, offense) {
  const m = String(spot ?? "").match(/^([A-Z&]+)?\s*(\d{1,3})$/);
  if (!m) return null;
  return !m[1] || m[1] === offense ? +m[2] : 100 - +m[2];
}
function driveChart(d, teams) {
  const seen = new Set(),
    drives = [...arr(d.drives?.previous), d.drives?.current].filter(
      (x) => x && !seen.has(x.id) && seen.add(x.id),
    );
  if (!drives.length) return "";
  const live = comp(d.header).status?.type?.state === "in",
    color = (id) => {
      const c = teams.find((t) => String(t.team?.id) === String(id))?.team
        ?.color;
      return /^[0-9a-f]{6}$/i.test(c) ? "#" + c : "currentColor";
    };
  const row = (x, i) => {
    const offense = x.team?.abbreviation,
      a = fromOwnGoal(x.start?.text, offense),
      b = fromOwnGoal(x.end?.text, offense) ?? a,
      current = live && i === 0 && !x.displayResult;
    const bar =
      a === null
        ? ""
        : `<svg class="drive-bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="field" width="100" height="10"/>${[10, 20, 30, 40, 50, 60, 70, 80, 90].map((y) => `<line x1="${y}" y1="0" x2="${y}" y2="10"/>`).join("")}<rect class="gain" x="${Math.min(a, b)}" y="2" width="${Math.max(1, Math.abs(b - a))}" height="6" rx="1" fill="${color(x.team?.id)}"/></svg>`;
    return `<div class="drive${x.isScore ? " scored" : ""}${current ? " current" : ""}">${logo(x.team)}<div><div class="drive-head"><strong>${text(x.displayResult || (current ? "In progress" : x.result))}</strong><span class="muted">Q${text(x.start?.period?.number)} ${text(x.start?.clock?.displayValue)} · ${text(x.start?.text)} → ${text(x.end?.text)} · ${text(x.description)}</span></div>${bar}</div></div>`;
  };
  return `<section class="panel"><h2>Drive chart</h2><p class="muted">Each bar runs from where the drive started to where it ended, with the offense's own goal line on the left.</p>${drives
    .reverse()
    .map(row)
    .join("")}</section>`;
}
function preview(l, d) {
  const lastFive = arr(d.lastFiveGames)
      .map(
        (t) =>
          `<div><h3 class="th-team">${logo(t.team)}${text(teamName(t.team))}</h3>${table(
            ["Date", "Opponent", "Result"],
            arr(t.events).map((e) => [
              shortDate(e.gameDate),
              {
                html: `<span class="th-team">${esc(e.atVs || "")} ${logo(e.opponent)}${text(e.opponent?.abbreviation)}</span>`,
              },
              {
                html: `<span class="${e.gameResult === "W" ? "plus" : e.gameResult === "L" ? "minus" : ""}">${text(e.gameResult)}</span> ${text(e.score)}`,
              },
            ]),
            "lastfive",
          )}</div>`,
      )
      .join(""),
    series = arr(d.seasonseries)
      .map((s) => `<p><strong>${text(s.title)}</strong> · ${text(s.summary)}</p>`)
      .join("");
  return (
    (arr(d.boxscore?.teams).length ? stats(d, "Season stats") : "") +
    (lastFive
      ? `<section class="panel"><h2>Last five games</h2><div class="split">${lastFive}</div></section>`
      : "") +
    (series ? `<section class="panel"><h2>Season series</h2>${series}</section>` : "")
  );
}
function gameInjuries(l, d) {
  const teams = arr(d.injuries).filter((t) => injured(t.injuries).length);
  return teams.length
    ? `<section class="panel"><h2>Injuries</h2>${teams
        .map(
          (t) =>
            `<h3 class="th-team">${logo(t.team)}${text(teamName(t.team))}</h3>${injuryTable(l, t.injuries)}`,
        )
        .join("")}</section>`
    : "";
}
// Cells are escaped text, or {html} for trusted markup. Rows are cell arrays,
// {group} for a full-width subheading, or {cls, cells, note} for a styled row
// whose optional note fills the remaining columns.
const cell = (x) => (x?.html !== undefined ? x.html : text(x));
function table(headers, rows, cls = "") {
  const row = (r) =>
    Array.isArray(r)
      ? `<tr>${r.map((x) => `<td>${cell(x)}</td>`).join("")}</tr>`
      : r.group
        ? `<tr class="group"><th colspan="${headers.length}" scope="colgroup">${text(r.group)}</th></tr>`
        : `<tr class="${esc(r.cls)}">${r.cells.map((x) => `<td>${cell(x)}</td>`).join("")}${r.note ? `<td class="note" colspan="${headers.length - r.cells.length}">${text(r.note)}</td>` : ""}</tr>`;
  return rows.length
    ? `<div class="tablewrap"><table class="${cls}"><thead><tr>${headers.map((x) => `<th scope="col">${cell(x)}</th>`).join("")}</tr></thead><tbody>${rows.map(row).join("")}</tbody></table></div>`
    : "";
}
// Final games mark the winner and dim the loser; ties and unknown results stay neutral.
function outcome(teams, state) {
  const decided = state === "post" && teams.some((t) => t.winner === true);
  return (t) => (decided ? (t.winner ? "winner" : "loser") : "");
}
const arrow = (result) =>
  `<span class="win-arrow"${result === "winner" ? ' role="img" aria-label="Winner">◀' : ' aria-hidden="true">'}</span>`;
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
function networks(c) {
  return [
    ...new Set(
      [
        ...arr(c.broadcasts).flatMap((x) => [...arr(x.names), x.media?.shortName]),
        ...arr(c.geoBroadcasts).map((x) => x.media?.shortName),
        c.broadcast,
      ].filter(Boolean),
    ),
  ];
}
const broadcasts = (c) => networks(c).join(" · ");
function card(e, l) {
  const c = comp(e),
    s = c.status || e.status || {},
    type = s.type || {},
    teams = arr(c.competitors)
      .slice()
      .sort((a, b) => (a.homeAway === "away" ? -1 : 1)),
    sit = c.situation || {},
    result = outcome(teams, type.state);
  return `<a class="card" href="/game/${l}/${esc(e.id)}"><div class="card-head"><span>${esc(arr(c.notes)[0]?.headline || (detailPage ? leagues[l] : ""))}</span><span class="${type.state === "in" ? "live" : type.state === "post" ? "final" : ""}">${text(type.name === "STATUS_SCHEDULED" ? when(e.date) : type.shortDetail || type.description)}</span></div>${teams.map((t) => `<div class="teamline ${result(t)}">${logo(t.team)}<div class="teamname">${t.curatedRank?.current && t.curatedRank.current <= 25 ? `<span class="muted">${t.curatedRank.current}</span> ` : ""}${text(teamName(t.team))}<small>${text(t.team?.abbreviation)} · ${text(t.homeAway)} ${esc(t.records?.[0]?.summary || "")}${String(sit.possession) === String(t.team?.id) ? " · ● possession" : ""}</small></div><span class="score">${type.state === "pre" ? "" : text(t.score?.displayValue ?? t.score)}</span>${arrow(result(t))}</div>`).join("")}<div class="broadcast">${esc([broadcasts(c), sit.downDistanceText, c.venue?.fullName].filter(Boolean).join(" · ") || "Broadcast TBD")}</div></a>`;
}
const link = (path, label, current) =>
  `<a href="${esc(path)}"${current ? ' aria-current="page"' : ""}>${esc(label)}</a>`;
const subtabs = (items) =>
  `<nav class="subtabs">${items.map(([path, label, current]) => link(path, label, current)).join("")}</nav>`;
const teamLink = (l, t, full) =>
  ({
    html: `<a class="th-team" href="/team/${l}/${esc(t?.id)}">${logo(t)}${text(full ? fullName(t) : teamName(t))}</a>`,
  });
const dateTitle = (d) =>
  new Date(d + "T12:00").toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
function nav() {
  $("leagues").innerHTML =
    Object.entries(leagues)
      .map(([id, label]) => link(`/${id}`, label, id === league))
      .join("") + link("/tv", "On TV", tvPage);
  $("sections").hidden = tvPage;
  $("sections").innerHTML = sections(league)
    .map(([id, label]) =>
      link(`/${league}${id ? "/" + id : ""}`, label, id === section),
    )
    .join("");
  $("dates").hidden = !["scores", "schedule", "tv"].includes(section);
  $("filters").hidden = section !== "scores";
  for (const b of document.querySelectorAll("[data-day]"))
    b.hidden = section !== "scores" && b.dataset.day !== "0";
  $("weekly").hidden = section !== "scores" || !football(league);
  $("conference").hidden = !college(league);
  $("filter").querySelector('[value="top"]').hidden = !college(league);
}
const weekly = () =>
  section === "schedule" ||
  section === "tv" ||
  ($("week").checked && football(league));
// Live games first, then upcoming, then finished; start order within each.
const STATE_ORDER = { in: 0, pre: 1, post: 2 };
const stateRank = (e) => STATE_ORDER[comp(e).status?.type?.state] ?? 1;
const byState = (a, b) =>
  stateRank(a) - stateRank(b) || String(a.date).localeCompare(String(b.date));
const byDay = (days) => [...days].sort(([a], [b]) => a.localeCompare(b));
// Events whose local start date falls within [start, end], live games first.
async function events(start, end) {
  const r = await api(
    `${league}/scoreboard?start=${day(start, -1)}&end=${day(end, 1)}`,
  );
  const list = arr(r.data.events)
    .filter((e) => {
      const d = localDate(new Date(e.date));
      return d >= start && d <= end;
    })
    .sort(byState);
  return [r, list];
}
async function conferences() {
  if (!college(league)) return new Map();
  try {
    const r = await api(`${league}/standings`);
    return new Map(arr(r.data.children).map((g) => [String(g.id), g.name]));
  } catch {
    return new Map(); // Scores remain available independently of standings.
  }
}
const isFavorite = (e) =>
  arr(comp(e).competitors).some((t) => favorites.has(key(league, t.team)));
async function scores() {
  const seq = generation,
    start = $("date").value,
    end = weekly() ? day(start, 6) : start;
  const [[r, games], groups] = await Promise.all([
    events(start, end),
    conferences(),
  ]);
  if (seq !== generation) return;
  const confKey = `alanix-conference-${league}`,
    f = $("filter").value,
    conf = sessionStorage.getItem(confKey) || "";
  $("conference").innerHTML =
    '<option value="">All conferences</option>' +
    [...groups]
      .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`)
      .join("");
  $("conference").value = groups.has(conf) ? conf : "";
  const filtered = games
    .filter((e) => {
      const teams = arr(comp(e).competitors),
        state = comp(e).status?.type?.state;
      return (
        (f === "all" ||
          f === state ||
          (f === "favorites" && isFavorite(e)) ||
          (f === "top" &&
            teams.some((t) => t.curatedRank?.current <= 25))) &&
        (!groups.has(conf) ||
          teams.some((t) => String(t.team?.conferenceId) === conf))
      );
    })
    .sort((a, b) => Number(isFavorite(b)) - Number(isFavorite(a)));
  return {
    html: `<h1>${weekly() ? "Week of " : ""}${dateTitle(start)}</h1><div class="grid">${filtered.map((e) => card(e, league)).join("")}</div>${filtered.length ? "" : '<p class="panel">No games match these filters.</p>'}`,
    results: [r],
    live: games.some((e) => comp(e).status?.type?.state === "in"),
  };
}
function matchup(e, l = league) {
  const c = comp(e),
    state = c.status?.type?.state,
    teams = arr(c.competitors)
      .slice()
      .sort((a, b) => (a.homeAway === "away" ? -1 : 1)),
    result = outcome(teams, state),
    side = (t) =>
      `<span class="${result(t)}">${logo(t.team)}${t.curatedRank?.current <= 25 ? `<small>${t.curatedRank.current}</small> ` : ""}${text(teamName(t.team))}${state === "pre" ? "" : ` <b>${text(t.score?.displayValue ?? t.score)}</b>`}</span>`;
  return [
    {
      html: `<a class="matchup" href="/game/${l}/${esc(e.id)}">${teams.map(side).join('<span class="at">@</span>')}</a>`,
    },
    {
      html: `<span class="${state === "in" ? "live" : ""}">${text(
        c.status?.type?.name === "STATUS_SCHEDULED"
          ? new Date(e.date).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })
          : c.status?.type?.shortDetail,
      )}</span>`,
    },
    broadcasts(c) || "—",
    c.venue?.fullName,
  ];
}
async function schedule() {
  const start = $("date").value,
    end = day(start, 6),
    [r, games] = await events(start, end),
    days = new Map();
  for (const e of games) {
    const d = localDate(new Date(e.date));
    days.set(d, [...(days.get(d) || []), e]);
  }
  return {
    html: `<h1>Schedule</h1><p class="muted">${dateTitle(start)} – ${dateTitle(end)}</p>${byDay(days)
      .map(
        ([d, list]) =>
          `<section class="panel"><h2>${dateTitle(d)}</h2>${table(["Matchup", "Time / Result", "TV", "Venue"], list.map((e) => matchup(e, league)), "schedule")}</section>`,
      )
      .join("")}${games.length ? "" : '<p class="panel">No games scheduled this week.</p>'}`,
    results: [r],
    live: games.some((e) => comp(e).status?.type?.state === "in"),
  };
}
// Over-the-air broadcast networks.
const ANTENNA = /^(ABC|NBC|CBS|FOX)$/i;
async function antenna() {
  const start = $("date").value,
    end = day(start, 6),
    results = await Promise.all(
      Object.keys(leagues).map((l) =>
        api(`${l}/scoreboard?start=${day(start, -1)}&end=${day(end, 1)}`)
          .then((r) => [l, r])
          .catch(() => [l, null]),
      ),
    );
  if (results.every(([, r]) => !r)) throw Error("Unavailable");
  const games = results
    .flatMap(([l, r]) =>
      arr(r?.data.events).map((e) => {
        const net = networks(comp(e))
          .flatMap((n) => String(n).split("/"))
          .map((n) => n.trim())
          .find((n) => ANTENNA.test(n));
        return { l, e, net: net?.toUpperCase(), d: localDate(new Date(e.date)) };
      }),
    )
    .filter((g) => g.net && g.d >= start && g.d <= end)
    .sort((a, b) => byState(a.e, b.e) || a.net.localeCompare(b.net));
  const days = new Map();
  for (const g of games) days.set(g.d, [...(days.get(g.d) || []), g]);
  return {
    html: `<h1>On antenna TV</h1><p class="muted">Games on ABC, CBS, FOX and NBC from ${dateTitle(start)} to ${dateTitle(end)}.</p>${byDay(days)
      .map(
        ([d, list]) =>
          `<section class="panel"><h2>${dateTitle(d)}</h2>${table(
            ["Network", "League", "Matchup", "Time / Result"],
            list.map((g) => {
              const [match, time] = matchup(g.e, g.l);
              return [
                { html: `<span class="network">${esc(g.net)}</span>` },
                leagues[g.l],
                match,
                time,
              ];
            }),
            "antenna",
          )}</section>`,
      )
      .join("")}${games.length ? "" : '<p class="panel">No antenna TV games found for these dates.</p>'}${results.some(([, r]) => !r) ? '<p class="muted">Some leagues are temporarily unavailable.</p>' : ""}`,
    results: results.map(([, r]) => r),
    live: games.some((g) => comp(g.e).status?.type?.state === "in"),
  };
}
function leaderCard(c, n) {
  return `<section class="panel leader-card"><h3>${text(c.displayName || c.name)}</h3><ol>${arr(
    c.leaders,
  )
    .slice(0, n)
    .map(
      (x) =>
        `<li>${x.team ? logo(x.team) : headshot(x.athlete)}<span>${playerLink(league, x.athlete)}${x.team?.abbreviation ? ` <small>${esc(x.team.abbreviation)}</small>` : ""}</span><strong>${text(x.displayValue)}</strong></li>`,
    )
    .join("")}</ol></section>`;
}
// ESPN's standings columns per league, as [stat type, label].
const STANDINGS = {
  nba: [
    ["wins", "W"],
    ["losses", "L"],
    ["winpercent", "PCT"],
    ["gamesbehind", "GB"],
    ["home", "HOME"],
    ["road", "AWAY"],
    ["vsdiv", "DIV"],
    ["vsconf", "CONF"],
    ["avgpointsfor", "PPG"],
    ["avgpointsagainst", "OPP PPG"],
    ["differential", "DIFF"],
    ["streak", "STRK"],
    ["lasttengames", "L10"],
  ],
  nfl: [
    ["wins", "W"],
    ["losses", "L"],
    ["ties", "T"],
    ["winpercent", "PCT"],
    ["home", "HOME"],
    ["road", "AWAY"],
    ["vsdiv", "DIV"],
    ["vsconf", "CONF"],
    ["pointsfor", "PF"],
    ["pointsagainst", "PA"],
    ["differential", "DIFF"],
    ["streak", "STRK"],
  ],
  cfb: [
    ["vsconf", "CONF"],
    ["total", "OVERALL"],
    ["homerecord", "HOME"],
    ["awayrecord", "AWAY"],
    ["pointsfor", "PF"],
    ["pointsagainst", "PA"],
    ["pointdifferential", "DIFF"],
    ["streak", "STRK"],
    ["vsaprankedteams", "VS AP"],
  ],
  cbb: [
    ["vsconf", "CONF"],
    ["total", "OVERALL"],
    ["winpercent", "PCT"],
    ["home", "HOME"],
    ["road", "AWAY"],
    ["avgpointsfor", "PPG"],
    ["avgpointsagainst", "OPP PPG"],
    ["streak", "STRK"],
    ["vsaprankedteams", "VS AP"],
  ],
};
const ASCENDING = new Set([
  "team",
  "losses",
  "gamesbehind",
  "pointsagainst",
  "avgpointsagainst",
]);
const stat = (e, type) => arr(e.stats).find((s) => s.type === type);
function sortValue(s) {
  if (Number.isFinite(s?.value)) return s.value;
  const m = String(s?.displayValue ?? "").match(/^(\d+)-(\d+)(?:-(\d+))?$/);
  if (m) return +m[1] / Math.max(1, +m[1] + +m[2] + +(m[3] || 0));
  const n = parseFloat(String(s?.displayValue).replace(/^\+/, ""));
  return Number.isFinite(n) ? n : -Infinity;
}
// Point differentials are green when positive and red when negative, as on ESPN.
function diffCell(type, value) {
  if (!/differential/.test(type)) return value;
  const n = parseFloat(String(value));
  return n
    ? { html: `<span class="${n > 0 ? "plus" : "minus"}">${text(value)}</span>` }
    : value;
}
// ESPN's entry order is not the standings order: use distinct playoff seeds,
// otherwise win percentage.
function standingsOrder(entries) {
  const seed = (e) => stat(e, "playoffseed")?.value,
    seeded =
      entries.every((e) => Number.isFinite(seed(e))) &&
      new Set(entries.map(seed)).size === entries.length,
    pct = (e) => sortValue(stat(e, "winpercent") || stat(e, "total"));
  return entries
    .slice()
    .sort((a, b) => (seeded ? seed(a) - seed(b) : pct(b) - pct(a)));
}
function standingsTable(entries, columns, limit = Infinity, sortable = true) {
  const cols = columns.filter(([type]) => entries.some((e) => stat(e, type)));
  let rows = standingsOrder(entries);
  if (standSort && sortable) {
    const sign = standSort.dir === "asc" ? 1 : -1;
    rows = rows
      .slice()
      .sort((a, b) => {
        if (standSort.type === "team")
          return sign * fullName(a.team).localeCompare(fullName(b.team));
        const av = sortValue(stat(a, standSort.type)),
          bv = sortValue(stat(b, standSort.type));
        if (av === bv) return 0;
        if (av === -Infinity) return 1;
        if (bv === -Infinity) return -1;
        return sign * (av - bv);
      });
  }
  const head = ([type, label]) =>
    sortable
      ? {
          html: `<button class="sort" data-sort="${type}" aria-pressed="${standSort?.type === type}">${esc(label)}${standSort?.type === type ? (standSort.dir === "asc" ? " ▲" : " ▼") : ""}</button>`,
        }
      : label;
  return table(
    [head(["team", "Team"]), ...cols.map(head)],
    rows
      .slice(0, limit)
      .map((e) => [
        teamLink(league, e.team, !college(league)),
        ...cols.map(([type]) => diffCell(type, stat(e, type)?.displayValue)),
      ]),
    "standings",
  );
}
async function home() {
  const today = localDate(new Date()),
    favs = [...favorites]
      .filter((k) => typeof k === "string" && k.startsWith(league + ":"))
      .slice(0, 4)
      .map((k) => k.split(":")[1]);
  const settled = await Promise.allSettled([
    events(today, today),
    college(league)
      ? api(`${league}/rankings`)
      : api(`${league}/standings?level=2`),
    api(`${league}/leaders`),
    ...favs.map((id) => api(`${league}/team/${id}`)),
  ]);
  const [games, ranked, leaders, ...teams] = settled.map((x) =>
    x.status === "fulfilled" ? x.value : null,
  );
  if (settled.every((x) => x.status === "rejected")) throw Error("Unavailable");
  const followed = teams
    .filter(Boolean)
    .map((r) => {
      const list = arr(r.data.events),
        state = (e) => comp(e).status?.type?.state,
        last = list.filter((e) => state(e) === "post").at(-1),
        next = list.find((e) => state(e) === "in" || state(e) === "pre");
      return `<h3 class="th-team">${logo(r.data.team)}${text(r.data.team?.displayName)}</h3><div class="grid">${[last, next]
        .filter(Boolean)
        .map((e) => card(e, league))
        .join("")}</div>`;
    })
    .join("");
  const snapshot = !ranked
    ? ""
    : college(league)
      ? (() => {
          const poll = arr(ranked.data.rankings)[0];
          return poll
            ? `<section class="panel"><h2>${text(poll.name)}</h2>${table(
                ["#", "Team", "Record"],
                arr(poll.ranks)
                  .slice(0, 10)
                  .map((t) => [
                    t.current,
                    teamLink(league, t.team),
                    t.recordSummary,
                  ]),
                "ranks",
              )}<a class="more" href="/${league}/rankings">Full rankings ›</a></section>`
            : "";
        })()
      : `<section class="panel"><h2>Standings</h2>${arr(ranked.data.children)
          .map(
            (g) =>
              `<h3>${text(g.name)}</h3>${standingsTable(arr(g.standings?.entries), STANDINGS[league].slice(0, 4), 8, false)}`,
          )
          .join("")}<a class="more" href="/${league}/standings">Full standings ›</a></section>`;
  const todays = games?.[1] || [];
  return {
    html: `<h1>${leagues[league]}</h1><div class="home"><div><h2>Today</h2>${
      games
        ? todays.length
          ? `<div class="grid">${todays.map((e) => card(e, league)).join("")}</div>`
          : `<p class="panel">No games today. <a class="more" href="/${league}/schedule">See the schedule ›</a></p>`
        : '<p class="panel">Scores are temporarily unavailable.</p>'
    }<h2>Your teams</h2>${followed || '<p class="panel muted">Star a team on its page or in Teams to follow it here.</p>'}</div><div>${snapshot}${
      leaders
        ? `<h2>Leaders</h2><div class="leader-grid">${arr(
            leaders.data.leaders?.categories,
          )
            .slice(0, 6)
            .map((c) => leaderCard(c, 3))
            .join("")}</div><a class="more" href="/${league}/stats">All stats ›</a>`
        : ""
    }</div></div>`,
    results: [games?.[0], ranked, leaders, ...teams],
    live: todays.some((e) => comp(e).status?.type?.state === "in"),
  };
}
async function standings() {
  const views = college(league)
      ? []
      : [
          ["league", "League", 1],
          ["conference", "Conference", 2],
          ["division", "Division", 3],
        ],
    fallback = league === "nfl" ? "division" : "conference",
    view =
      views.find((v) => v[0] === query.get("group")) ||
      views.find((v) => v[0] === fallback);
  const r = await api(`${league}/standings${view ? "?level=" + view[2] : ""}`),
    conf = query.get("conf") || "",
    groups = arr(r.data.children);
  const walk = (g, depth) =>
    arr(g.standings?.entries).length
      ? `<section class="panel">${depth ? `<h3>${text(g.name)}</h3>` : ""}${standingsTable(arr(g.standings.entries), STANDINGS[league])}</section>`
      : arr(g.children)
          .map(
            (c) =>
              (depth === 0 && arr(c.children).length
                ? `<h2>${text(c.name)}</h2>`
                : "") + walk(c, depth + 1),
          )
          .join("");
  const shown = college(league)
    ? groups
        .filter((g) => !conf || String(g.id) === conf)
        .map((g) => walk(g, 1))
        .join("")
    : walk(r.data, 0);
  return {
    html: `<h1>Standings</h1>${
      views.length
        ? subtabs(views.map(([id, label]) => [`?group=${id}`, label, id === view[0]]))
        : `<div class="toolbar"><select data-nav aria-label="Conference"><option value="?">All conferences</option>${groups
            .map(
              (g) =>
                `<option value="?conf=${esc(g.id)}"${String(g.id) === conf ? " selected" : ""}>${esc(g.name)}</option>`,
            )
            .join("")}</select></div>`
    }<p class="muted">Select a column heading to sort.</p>${shown || '<p class="panel">No standings available.</p>'}`,
    results: [r],
  };
}
// Sort used when a player stats category is first opened.
const STAT_SORT = {
  passing: "passingYards",
  rushing: "rushingYards",
  receiving: "receivingYards",
  defensive: "totalTackles",
  scoring: "totalPoints",
  offensive: "avgPoints",
};
async function statsPage() {
  const players = query.get("view") === "players",
    tabs = subtabs([
      [`/${league}/stats`, "Leaders", !players],
      [`/${league}/stats?view=players`, "Players", players],
    ]);
  if (!players) {
    const r = await api(`${league}/leaders`),
      categories = arr(r.data.leaders?.categories);
    return {
      html: `<h1>Stats</h1>${tabs}<div class="leader-grid">${categories
        .map((c) => leaderCard(c, 5))
        .join("")}</div>${categories.length ? "" : '<p class="panel">No leaders available.</p>'}`,
      results: [r],
    };
  }
  const sort =
      query.get("sort") ||
      (football(league) ? "passing.passingYards:desc" : "offensive.avgPoints:desc"),
    page = Math.min(200, Math.max(1, Math.floor(Number(query.get("page")) || 1))),
    r = await api(
      `${league}/stats?sort=${encodeURIComponent(sort)}&page=${page}`,
    ),
    cats = arr(r.data.categories),
    [sortCat, sortRest] = sort.split("."),
    [sortName, sortDir] = String(sortRest).split(":"),
    cat = cats.find((c) => c.name === sortCat) || cats[0];
  if (!cat) throw Error("No statistics");
  const url = (name, dir, p = 1) =>
    `/${league}/stats?view=players&sort=${cat.name}.${name}:${dir}${p > 1 ? "&page=" + p : ""}`;
  const pages = Number(r.data.pagination?.pages) || 1,
    labels = arr(cat.labels),
    shown = arr(cat.names).map((_, i) => i);
  return {
    html: `<h1>Stats</h1>${tabs}${subtabs(
      cats.map((c) => [
        `/${league}/stats?view=players&sort=${c.name}.${arr(c.names).includes(STAT_SORT[c.name]) ? STAT_SORT[c.name] : arr(c.names)[0]}:desc`,
        c.displayName?.replace(/^Own /, "") || c.name,
        c === cat,
      ]),
    )}<section class="panel">${table(
      [
        "Player",
        "Team",
        ...shown.map((i) => {
          const name = cat.names[i],
            current = name === sortName;
          return {
            html: `<a class="sort" title="${esc(arr(cat.displayNames)[i])}" href="${esc(url(name, current && sortDir === "desc" ? "asc" : "desc"))}"${current ? ' aria-current="true"' : ""}>${esc(labels.indexOf(labels[i]) !== labels.lastIndexOf(labels[i]) ? arr(cat.displayNames)[i] || name : labels[i] || name)}${current ? (sortDir === "asc" ? " ▲" : " ▼") : ""}</a>`,
          };
        }),
      ],
      arr(r.data.athletes).map((a, i) => [
        {
          html: `<span class="rank">${(page - 1) * 50 + i + 1}</span>${playerLink(league, a.athlete)}${a.athlete?.position?.abbreviation ? ` <small>${esc(a.athlete.position.abbreviation)}</small>` : ""}`,
        },
        {
          html: `<span class="th-team">${logo({ logos: a.athlete?.teamLogos })}${text(a.athlete?.teamShortName)}</span>`,
        },
        ...shown.map(
          (i) =>
            arr(arr(a.categories).find((c) => c.name === cat.name)?.totals)[i],
        ),
      ]),
      "boxscore players",
    )}</section><nav class="pager">${page > 1 ? `<a href="${esc(url(sortName, sortDir, page - 1))}">‹ Previous</a>` : "<span></span>"}<span class="muted">Page ${page} of ${pages}</span>${page < Math.min(pages, 200) ? `<a href="${esc(url(sortName, sortDir, page + 1))}">Next ›</a>` : "<span></span>"}</nav>`,
    results: [r],
  };
}
// Box score lists follow the scoreboard header's team order.
function headerOrder(d, list) {
  const ids = arr(comp(d.header).competitors).map((t) => String(t.team?.id));
  return list
    .slice()
    .sort(
      (a, b) => ids.indexOf(String(a.team?.id)) - ids.indexOf(String(b.team?.id)),
    );
}
function teamTabs(teams, selected) {
  return `<div class="tabs team-tabs" aria-label="Team">${teams.map((t, i) => `<button data-boxteam="${i}" aria-pressed="${i === selected}">${logo(t.team)}${text(teamName(t.team))}</button>`).join("")}</div>`;
}
function box(d) {
  const teams = headerOrder(d, arr(d.boxscore?.players)),
    i = Math.min(boxTeam, teams.length - 1),
    t = teams[i];
  const player = (a) => ({
    html: `${playerLink(league, a.athlete)}${a.athlete?.position?.abbreviation ? ` <small>${esc(a.athlete.position.abbreviation)}</small>` : ""}`,
  });
  return `${teamTabs(teams, i)}<section class="panel">${arr(t.statistics)
    .map((s) => {
      const headers = [
          s.text || s.name || "Player",
          ...arr(s.labels || s.names || s.keys),
        ],
        athletes = arr(s.athletes),
        rows = (list) =>
          list.map((a) =>
            arr(a.stats).length
              ? [player(a), ...a.stats]
              : {
                  cls: "dnp",
                  cells: [player(a)],
                  note: a.didNotPlay
                    ? `DNP${a.reason ? " · " + String(a.reason).toLowerCase() : ""}`
                    : "—",
                },
          ),
        split = athletes.some((a) => typeof a.starter === "boolean");
      return table(
        headers,
        [
          ...(split
            ? [
                { group: "Starters" },
                ...rows(athletes.filter((a) => a.starter)),
                { group: "Bench" },
                ...rows(athletes.filter((a) => !a.starter)),
              ]
            : rows(athletes)),
          ...(arr(s.totals).length
            ? [{ cls: "total", cells: ["Team", ...s.totals] }]
            : []),
        ],
        "boxscore",
      );
    })
    .join("")}</section>`;
}
// Team stats where the smaller value is better, and ones with no better side.
const LOWER_BETTER = /turnover|foul|penalt|interception|fumble|sack|conceded|against|allowed/i,
  NO_BETTER = /leadChanges|timesTied|technical|flagrant/i;
// Comparable number from a display value: "31:20" as seconds, "42-88" as a
// success rate (or its first number when lower is better), else the number.
function statNumber(v, lower) {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d+):(\d{2})$/);
  if (m) return +m[1] * 60 + +m[2];
  m = s.match(/^(\d+(?:\.\d+)?)\s*[-/]\s*(\d+(?:\.\d+)?)$/);
  if (m) return lower || +m[2] === 0 ? +m[1] : +m[1] / +m[2];
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}
function stats(d, title = "") {
  const teams = headerOrder(d, arr(d.boxscore?.teams)),
    names = [
      ...new Set(teams.flatMap((t) => arr(t.statistics).map((s) => s.name))),
    ],
    find = (t, n) => arr(t.statistics).find((s) => s.name === n);
  const row = (n) => {
    const label = teams.map((t) => find(t, n)?.label).find(Boolean) || n,
      values = teams.map((t) => find(t, n)?.displayValue),
      lower = LOWER_BETTER.test(n + " " + label),
      nums = values.map((v) => statNumber(v, lower)),
      best =
        teams.length === 2 &&
        !NO_BETTER.test(n) &&
        nums.every((x) => x !== null) &&
        nums[0] !== nums[1]
          ? (nums[0] < nums[1]) === lower
            ? 0
            : 1
          : -1;
    return [
      label,
      ...values.map((v, i) =>
        i === best ? { html: `<strong>${text(v)}</strong>` } : v,
      ),
    ];
  };
  return `<section class="panel">${title ? `<h2>${esc(title)}</h2>` : ""}${table(
    [
      "Statistic",
      ...teams.map((t) => ({
        html: `<span class="th-team">${logo(t.team)}${text(t.team?.abbreviation || teamName(t.team))}</span>`,
      })),
    ],
    names.map(row),
    "compare",
  )}<p class="muted">Bold marks the better value.</p></section>`;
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
        `<div class="play ${x.scoringPlay ? "scoring" : ""}"><div class="play-time"><span>${text(x.clock?.displayValue)}</span><small>Period ${text(x.period?.number)}</small></div><div>${text(x.text || x.shortText)}${x.scoringPlay ? `<div class="play-score">${text(x.awayScore)}–${text(x.homeScore)}</div>` : ""}</div></div>`,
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
function probability(d, teams, plays = []) {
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
    if (!predictions.every(([t, n]) => t && Number.isFinite(n) && n >= 0 && n <= 100))
      return "";
    return `<section class="panel"><h2>Pregame matchup predictor</h2><p>${predictions.map(([t, n]) => `${text(teamName(t.team))} ${n}%`).join(" · ")}</p></section>`;
  }
  const byId = new Map(plays.map((x) => [String(x.id), x])),
    abbr = (t) => t?.team?.abbreviation || teamName(t?.team),
    away1 = (x) => 1 - x.homeWinPercentage - (x.tiePercentage || 0),
    last = p.at(-1);
  const tips = p.map((x) => {
    const play = byId.get(String(x.playId)),
      at = play
        ? `${play.period?.displayValue || "Period " + play.period?.number} ${play.clock?.displayValue || ""}`.trim() + " · "
        : "";
    return `${at}${abbr(home)} ${Math.round(x.homeWinPercentage * 100)}% · ${abbr(away)} ${Math.round(away1(x) * 100)}%`;
  });
  return `<section class="panel"><h2>${comp(d.header).status?.type?.state === "post" ? "Final win probability history" : "Live win probability"}</h2><p>${text(teamName(home?.team))} ${Math.round(last.homeWinPercentage * 100)}% · ${text(teamName(away?.team))} ${Math.round(away1(last) * 100)}%${last.tiePercentage ? " · Tie " + Math.round(last.tiePercentage * 100) + "%" : ""}</p>${lineChart(
    p.map((x) => x.homeWinPercentage),
    tips,
    "Historical home team win probability",
    1,
    true,
  )}<p class="muted">Above the middle line favors ${text(abbr(home))}, below favors ${text(abbr(away))} · hover or touch for details</p></section>`;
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
      ...(arr(d.boxscore?.teams).length && c.status?.type?.state !== "pre"
        ? ["Team Stats"]
        : []),
      ...(p.length ? ["Play-by-Play", "Gamecast"] : []),
    ];
  if (!tabs.includes(selectedTab)) selectedTab = "Overview";
  const periods = [...new Set(p.map((x) => x.period?.number).filter(Boolean))];
  const result = outcome(ts, c.status?.type?.state);
  let detail = "";
  if (selectedTab === "Box Score") detail = box(d);
  else if (selectedTab === "Team Stats") detail = stats(d);
  else if (selectedTab === "Play-by-Play")
    detail = `<div class="toolbar"><select id="period"><option value="">All periods</option>${periods.map((x) => `<option>${esc(x)}</option>`).join("")}</select><label><input type="checkbox" id="scoring"> Scoring plays only</label></div><section class="panel" id="plays">${playList(p.slice().reverse())}</section>`;
  else if (selectedTab === "Gamecast") {
    detail =
      probability(d, ts, p) +
      (football(l)
        ? fieldPosition(d, p, ts) + driveChart(d, ts)
        : scoreProgression(p, ts) + basketballDetails(d, p, ts)) +
      `<section class="panel"><h2>Recent plays</h2>${playList(p.slice(-12).reverse())}</section>`;
  } else
    detail = `<section class="panel"><h2>Game information</h2><p>${text(d.gameInfo?.venue?.fullName)} ${esc(d.gameInfo?.attendance ? " · Attendance " + d.gameInfo.attendance : "")}</p><p>${esc(
      [...arr(d.broadcasts), ...arr(c.broadcasts)]
        .map((b) => b.media?.shortName || b.name || b.station)
        .filter(Boolean)
        .join(" · "),
    )}</p>${c.status?.type?.state === "pre" ? "" : table(
      [
        "Team",
        ...Array.from(
          { length: Math.max(0, ...ts.map((t) => arr(t.linescores).length)) },
          (_, i) => i + 1,
        ),
        "Total",
      ],
      ts.map((t) => ({
        cls: result(t),
        cells: [
          teamName(t.team),
          ...arr(t.linescores).map((x) => x.displayValue ?? x.value),
          t.score,
        ],
      })),
      "linescore",
    )}</section>${probability(d, ts, p)}${c.status?.type?.state === "pre" ? preview(l, d) : ""}${c.status?.type?.state === "post" ? "" : gameInjuries(l, d)}${arr(d.scoringPlays).length ? `<section class="panel"><h2>Scoring summary</h2>${playList(d.scoringPlays)}</section>` : ""}${arr(
      d.leaders,
    )
      .map(
        (t) =>
          `<section class="panel"><h2 class="th-team">${logo(t.team)}${text(teamName(t.team))} ${c.status?.type?.state === "pre" ? "season leaders" : "leaders"}</h2><div class="leaders">${arr(
            t.leaders,
          )
            .map(
              (x) =>
                `<div class="leader"><span class="muted">${text(x.displayName || x.name)}</span>${arr(
                  x.leaders,
                )
                  .slice(0, 1)
                  .map(
                    (y) =>
                      `<strong>${playerLink(l, y.athlete)}</strong><span>${text(y.displayValue)}</span>`,
                  )
                  .join("")}</div>`,
            )
            .join("")}</div></section>`,
      )
      .join("")}`;
  return {
    html: `<a class="back" href="/${l}/scores">‹ Scores</a><h1>${text(d.header?.shortName || ts.map((t) => teamName(t.team)).join(" vs "))}</h1><section class="panel game-head"><div class="card-head"><span>${leagues[l]}</span><span class="${c.status?.type?.state === "in" ? "live" : ""}">${text(c.status?.type?.shortDetail || when(c.date))}</span></div>${ts.map((t) => `<div class="teamline ${result(t)}">${logo(t.team)}<a class="teamname" href="/team/${l}/${esc(t.team?.id)}">${text(teamName(t.team))}<small>${text(t.homeAway)} ${esc(t.record?.[0]?.summary || "")}</small></a>${star(l, t.team)}<span class="score">${c.status?.type?.state === "pre" ? "" : text(t.score)}</span>${arrow(result(t))}</div>`).join("")}</section><div class="tabs">${tabs.map((t) => `<button data-tab="${t}" aria-pressed="${selectedTab === t}">${t}</button>`).join("")}</div>${detail}`,
    results: [r],
    live: c.status?.type?.state === "in",
    plays: p,
  };
}
async function teamsPage() {
  const r = await api(`${league}/${league === "cfb" ? "standings" : "teams"}`);
  const entries = (group) =>
    arr(group.standings?.entries).length
      ? arr(group.standings.entries)
      : arr(group.children).flatMap(entries);
  const teams = (
    league === "cfb"
      ? entries(r.data)
      : arr(r.data.sports?.[0]?.leagues?.[0]?.teams)
  )
    .map((x) => x.team)
    .filter(Boolean)
    .sort(
      (a, b) =>
        Number(favorites.has(key(league, b))) -
          Number(favorites.has(key(league, a))) ||
        String(a.displayName).localeCompare(String(b.displayName)),
    );
  return {
    html: `<h1>Teams</h1><input id="search" placeholder="Search teams" aria-label="Search teams"><div class="grid">${teams
      .map(
        (t) =>
          `<div class="card team-row" data-search="${esc((t.displayName || "").toLowerCase())}">${logo(t)}<a href="/team/${league}/${esc(t.id)}">${text(t.displayName)}</a>${star(league, t)}</div>`,
      )
      .join("")}</div>`,
    results: [r],
  };
}
async function rankings() {
  const r = await api(`${league}/rankings`);
  return {
    html: `<h1>Rankings</h1>${arr(r.data.rankings)
      .map((rank) => {
        // Committee rankings have no poll points.
        const points = arr(rank.ranks).some((t) => t.points > 0);
        return `<section class="panel"><h2>${text(rank.name)}</h2>${table(
          ["#", "Team", "Record", ...(points ? ["Points"] : [])],
          arr(rank.ranks).map((t) => [
            t.current,
            teamLink(league, t.team, true),
            t.recordSummary,
            ...(points ? [t.points] : []),
          ]),
          "ranks",
        )}</section>`;
      })
      .join("")}`,
    results: [r],
  };
}
const tabParam = (names) =>
  names.includes(query.get("tab")) ? query.get("tab") : names[0];
const tabLinks = (base, names) =>
  subtabs(
    names.map(([id, label]) => [
      id === names[0][0] ? base : `${base}?tab=${id}`,
      label,
      id === tabParam(names.map((n) => n[0])),
    ]),
  );
const humanize = (s) =>
  String(s ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
function teamSchedule(l, id, events) {
  return table(
    ["Date", "Opponent", "Result / Time", "TV"],
    events.map((e) => {
      const c = comp(e),
        state = c.status?.type?.state,
        us = arr(c.competitors).find((t) => String(t.team?.id) === String(id)),
        them = arr(c.competitors).find((t) => t !== us),
        score = (t) => t?.score?.displayValue ?? t?.score;
      return [
        shortDate(e.date),
        {
          html: `<a class="th-team" href="/team/${l}/${esc(them?.team?.id)}">${us?.homeAway === "away" ? "@" : "vs"} ${logo(them?.team)}${text(teamName(them?.team))}</a>`,
        },
        {
          html: `<a href="/game/${l}/${esc(e.id)}">${
            state === "post"
              ? `<span class="${us?.winner ? "plus" : them?.winner ? "minus" : ""}">${us?.winner ? "W" : them?.winner ? "L" : "T"}</span> ${text(score(us))}-${text(score(them))}`
              : state === "in"
                ? `<span class="live">${text(c.status?.type?.shortDetail)}</span>`
                : text(when(e.date))
          }</a>`,
        },
        broadcasts(c) || "—",
      ];
    }),
    "teamschedule",
  );
}
function roster(l, data) {
  const list = arr(data.athletes),
    groups = list[0]?.items
      ? list.map((g) => [humanize(g.position), arr(g.items)])
      : [["", list]];
  return groups
    .filter(([, items]) => items.length)
    .map(
      ([name, items]) =>
        `<section class="panel">${name ? `<h2>${text(name)}</h2>` : ""}${table(
          ["Player", "#", "Pos", "Age", "Ht", "Wt", "Exp", "College"],
          items.map((a) => [
            {
              html: `${playerLink(l, a)}${injured(a.injuries).length ? ` ${injuryStatus(injured(a.injuries)[0].status)}` : ""}`,
            },
            a.jersey,
            a.position?.abbreviation,
            a.age,
            a.displayHeight,
            a.displayWeight,
            a.experience?.displayValue ??
              (a.experience?.years === 0 ? "R" : a.experience?.years),
            a.college?.shortName || a.college?.name,
          ]),
          "roster",
        )}</section>`,
    )
    .join("");
}
function teamLeaders(data, n) {
  return `<div class="leader-grid">${arr(data?.results)
    .map((c) =>
      leaderCard(
        {
          displayName: c.sort
            ? humanize(
                c.sort.split(":")[0].replace(/^avg(.+)/, "$1 per game"),
              )
            : c.displayName,
          leaders: arr(c.leaders),
        },
        n,
      ),
    )
    .join("")}</div>`;
}
async function team(l, id) {
  const names = [
      ["overview", "Overview"],
      ["schedule", "Schedule"],
      ["roster", "Roster"],
      ["stats", "Stats"],
      ["injuries", "Injuries"],
    ],
    tab = tabParam(names.map((n) => n[0])),
    needs = {
      overview: ["schedule", "leaders", "injuries"],
      schedule: ["schedule"],
      roster: ["roster"],
      stats: ["statistics", "leaders"],
      injuries: ["injuries"],
    }[tab],
    path = (part) =>
      part === "schedule"
        ? `${l}/team/${id}`
        : part === "injuries"
          ? `${l}/injuries`
          : `${l}/team/${id}/${part}`;
  const settled = await Promise.allSettled(
      ["info", ...needs].map((p) => api(path(p))),
    ),
    got = Object.fromEntries(
      ["info", ...needs].map((p, i) => [
        p,
        settled[i].status === "fulfilled" ? settled[i].value : null,
      ]),
    );
  if (settled.every((x) => x.status === "rejected")) throw Error("Unavailable");
  const t = got.info?.data.team || got.schedule?.data.team || { id },
    events = arr(got.schedule?.data.events),
    state = (e) => comp(e).status?.type?.state,
    injuries =
      arr(got.injuries?.data.injuries).find((g) => String(g.id) === String(id))
        ?.injuries,
    hurt = injured(injuries),
    missing = '<p class="panel muted">This information is temporarily unavailable.</p>';
  let body = "";
  if (tab === "overview") {
    const last = events.filter((e) => state(e) === "post").at(-1),
      next = events.find((e) => state(e) === "in" || state(e) === "pre");
    body = `<div class="grid">${[last, next]
      .filter(Boolean)
      .map((e) => card(e, l))
      .join("")}</div>${got.leaders ? `<h2>Team leaders</h2>${teamLeaders(got.leaders.data, 3)}` : ""}${hurt.length ? `<section class="panel"><h2>Injuries</h2>${injuryTable(l, hurt)}</section>` : ""}`;
  } else if (tab === "schedule")
    body = got.schedule
      ? events.length
        ? `<section class="panel">${teamSchedule(l, id, events)}</section>`
        : '<p class="panel">No games scheduled.</p>'
      : missing;
  else if (tab === "roster")
    body = (got.roster && roster(l, got.roster.data)) || missing;
  else if (tab === "stats")
    body =
      (got.leaders
        ? `<h2>Team leaders</h2>${teamLeaders(got.leaders.data, 5)}`
        : "") +
      (got.statistics
        ? `<h2>Team statistics</h2>${arr(got.statistics.data.results?.stats?.categories)
            .map(
              (c) =>
                `<section class="panel"><h3>${text(c.displayName)}</h3>${(() => {
                  const ranked = arr(c.stats).some((s) => s.rankDisplayValue);
                  return table(
                    ["Statistic", "Value", ...(ranked ? ["League rank"] : [])],
                    arr(c.stats).map((s) => [
                      s.displayName,
                      s.displayValue,
                      ...(ranked ? [s.rankDisplayValue] : []),
                    ]),
                    "compare",
                  );
                })()}</section>`,
            )
            .join("")}`
        : "") || missing;
  else
    body = Array.isArray(got.injuries?.data.injuries)
      ? hurt.length
        ? `<section class="panel">${injuryTable(l, hurt)}</section>`
        : '<p class="panel">No injuries reported.</p>'
      : missing;
  return {
    html: `<h1 class="th-team team-title">${logo(t)} ${text(fullName(t))} ${star(l, t)}</h1><p class="muted">${[
      arr(t.record?.items)[0]?.summary,
      t.standingSummary,
    ]
      .filter(Boolean)
      .map(esc)
      .join(" · ")}</p>${tabLinks(`/team/${l}/${id}`, names)}${body}`,
    results: Object.values(got),
    live: events.some((e) => state(e) === "in"),
  };
}
// A season type's games in date order, with their event details.
function gameLog(data) {
  const events = data?.events || {};
  return arr(data?.seasonTypes).map((st) => {
    const seen = new Set();
    return {
      name: st.displayName,
      summary: st.summary,
      games: arr(st.categories)
        .flatMap((c) => arr(c.events))
        .filter((x) => !seen.has(x.eventId) && seen.add(x.eventId))
        .map((x) => ({ ...events[x.eventId], id: x.eventId, stats: arr(x.stats) }))
        .sort((a, b) => String(a.gameDate).localeCompare(String(b.gameDate))),
    };
  });
}
function gameRows(l, games) {
  return games.map((g) => [
    shortDate(g.gameDate),
    {
      html: `<span class="th-team">${esc(g.atVs || "")} ${logo(g.opponent)}${text(g.opponent?.abbreviation)}</span>`,
    },
    {
      html: `<a href="/game/${l}/${esc(g.id)}"><span class="${g.gameResult === "W" ? "plus" : g.gameResult === "L" ? "minus" : ""}">${text(g.gameResult)}</span> ${text(g.score)}</a>`,
    },
    ...g.stats,
  ]);
}
function progression(l, id, data) {
  const labels = arr(data?.labels),
    season =
      gameLog(data).find((s) => /regular/i.test(s.name) && s.games.length) ||
      gameLog(data).find((s) => s.games.length);
  if (!season || !labels.length) return "";
  const fallback = ["PTS", "YDS"].map((x) => labels.indexOf(x)).find((i) => i >= 0),
    chosen = query.has("stat") ? Number(query.get("stat")) : NaN,
    stat =
      Number.isInteger(chosen) && labels[chosen]
        ? chosen
        : (fallback ?? labels.length - 1),
    games = season.games.filter((g) => Number.isFinite(parseFloat(g.stats[stat]))),
    values = games.map((g) => parseFloat(g.stats[stat])),
    max = Math.max(1, ...values),
    min = Math.min(0, ...values);
  if (games.length < 2) return "";
  return `<section class="panel"><h2>Game-by-game progression</h2><div class="toolbar"><select data-nav aria-label="Statistic">${labels
    .map(
      (x, i) =>
        `<option value="/player/${l}/${esc(id)}?stat=${i}"${i === stat ? " selected" : ""}>${esc(x)}</option>`,
    )
    .join("")}</select><span class="muted">${text(season.name)} · season high ${Math.max(...values)} · average ${(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)}</span></div>${lineChart(
    values,
    games.map(
      (g, i) =>
        `${shortDate(g.gameDate)} ${g.atVs || ""} ${g.opponent?.abbreviation || ""} · ${labels[stat]} ${values[i]}`,
    ),
    `${labels[stat]} by game`,
    max * 1.1,
    false,
    min,
  )}</section>`;
}
async function player(l, id) {
  const names = [
      ["overview", "Overview"],
      ["stats", "Career stats"],
      ["gamelog", "Game log"],
      ["splits", "Splits"],
    ],
    tab = tabParam(names.map((n) => n[0])),
    part = tab === "overview" ? "gamelog" : tab,
    [bio, extra] = await Promise.all([
      api(`${l}/athlete/${id}/bio`),
      api(`${l}/athlete/${id}/${part}`).catch(() => null),
    ]),
    a = bio.data.athlete || {},
    x = extra?.data,
    missing = '<p class="panel muted">No statistics available.</p>';
  const facts = [
    ["Team", a.team ? teamLink(l, a.team, true).html : ""],
    ["Position", esc(a.position?.displayName || "")],
    ["Height, weight", esc([a.displayHeight, a.displayWeight].filter(Boolean).join(", "))],
    ["Age", esc(a.age ? `${a.age}${a.displayDOB ? ` (born ${a.displayDOB})` : ""}` : "")],
    ["Birthplace", esc(a.displayBirthPlace || "")],
    ["Draft", esc(a.displayDraft || "")],
    ["Experience", esc(a.displayExperience || "")],
    ["College", esc(a.college?.name || "")],
  ].filter(([, v]) => v);
  const summary = arr(a.statsSummary?.statistics);
  let body = "";
  if (tab === "overview") {
    const season = gameLog(x).find((s) => s.games.length),
      labels = arr(x?.labels);
    body =
      (summary.length
        ? `<section class="panel"><h2>${text(a.statsSummary.displayName)}</h2><div class="summary">${summary
            .map(
              (s) =>
                `<div><span class="muted">${esc(s.abbreviation || s.shortDisplayName)}</span><strong>${esc(s.displayValue)}</strong>${s.rankDisplayValue ? `<small>${esc(s.rankDisplayValue)} in league</small>` : ""}</div>`,
            )
            .join("")}</div></section>`
        : "") +
      progression(l, id, x) +
      (season
        ? `<section class="panel"><h2>Recent games</h2>${table(["Date", "Opponent", "Result", ...labels], gameRows(l, season.games.slice(-5).reverse()), "gamelog")}</section>`
        : "") || missing;
  } else if (tab === "stats")
    body =
      arr(x?.categories)
        .map(
          (c) =>
            `<section class="panel"><h2>${text(c.displayName)}</h2>${table(
              ["Season", "Team", ...arr(c.labels)],
              [
                ...arr(c.statistics).map((s) => [
                  s.season?.displayName,
                  {
                    html: `<span class="th-team">${logo(x.teams?.[s.teamSlug])}${text(x.teams?.[s.teamSlug]?.abbreviation || s.teamSlug)}</span>`,
                  },
                  ...arr(s.stats),
                ]),
                ...(arr(c.totals).length
                  ? [{ cls: "total", cells: ["Career", "", ...c.totals] }]
                  : []),
              ],
              "career",
            )}</section>`,
        )
        .join("") || missing;
  else if (tab === "gamelog") {
    const labels = arr(x?.labels);
    body =
      gameLog(x)
        .filter((s) => s.games.length)
        .map(
          (s) =>
            `<section class="panel"><h2>${text(s.name)}</h2>${table(
              ["Date", "Opponent", "Result", ...labels],
              [
                ...gameRows(l, s.games.slice().reverse()),
                ...arr(s.summary?.stats).map((t) => ({
                  cls: "total",
                  cells: [t.displayName, "", "", ...arr(t.stats)],
                })),
              ],
              "gamelog",
            )}</section>`,
        )
        .join("") || missing;
  } else
    body =
      arr(x?.splitCategories)
        .map(
          (c) =>
            `<section class="panel"><h2>${text(humanize(c.displayName === "split" ? "Overview" : c.displayName))}</h2>${table(
              ["Split", ...arr(x.labels)],
              arr(c.splits).map((s) => [s.displayName, ...arr(s.stats)]),
              "career",
            )}</section>`,
        )
        .join("") || missing;
  return {
    html: `<section class="panel player-head">${headshot(a)}<div><h1>${text(a.displayName)}</h1><p class="muted">${[a.displayJersey, a.position?.displayName, a.team?.displayName].filter(Boolean).map(esc).join(" · ")}</p><dl>${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></div></section>${tabLinks(`/player/${l}/${id}`, names)}${body}`,
    results: [bio, extra],
  };
}
const pages = {
  "": home,
  scores,
  schedule,
  standings,
  stats: statsPage,
  teams: teamsPage,
  rankings,
  tv: antenna,
  game: () => game(league, parts[2]),
  team: () => team(league, parts[2]),
  player: () => player(league, parts[2]),
};
const refreshes = new Set(["", "scores", "schedule", "game", "tv"]);
async function render() {
  sessionStorage.setItem(dateKey, $("date").value);
  sessionStorage.setItem("alanix-week", $("week").checked);
  clearTimeout(timer);
  const seq = ++generation;
  try {
    const page = pages[section];
    if (!page) throw Error("Unknown page");
    charts = [];
    const result = await page();
    if (seq !== generation) return;
    const oldPeriod = $("period")?.value,
      oldScoring = $("scoring")?.checked,
      oldSearch = $("search")?.value;
    const scroll = window.scrollY;
    content.innerHTML = result.html;
    window.scrollTo(0, scroll);
    stamp(result.results);
    chartHover();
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
    if (!document.hidden && (refreshes.has(section) || result.live))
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
// The schedule keeps its own start date so it can open on today.
const dateKey =
  section === "schedule" || section === "tv"
    ? `alanix-${section}-date`
    : "alanix-date";
$("theme").value = prefs.theme || "system";
if (!$("theme").value) $("theme").value = "system";
document.documentElement.dataset.theme = $("theme").value;
$("theme").onchange = () => {
  prefs.theme = $("theme").value;
  document.documentElement.dataset.theme = prefs.theme;
  save();
};
if (!leagues[league] && !tvPage) {
  location.replace(`/${leagues[prefs.league] ? prefs.league : "nba"}`);
} else {
  if (league) prefs.league = league;
  save();
  nav();
  $("date").value = sessionStorage.getItem(dateKey) || localDate(new Date());
  if (!$("date").value) $("date").value = localDate(new Date());
  $("week").checked = sessionStorage.getItem("alanix-week") === "true";
  $("filter").value = prefs.filter || "all";
  if (!$("filter").value || $("filter").selectedOptions[0]?.hidden) $("filter").value = "all";
  const shift = (n) => {
    $("date").value = day($("date").value, weekly() ? 7 * n : n);
    render();
  };
  $("prev").onclick = () => shift(-1);
  $("next").onclick = () => shift(1);
  for (const id of ["date", "filter", "conference", "week"])
    $(id).onchange = () => {
      if (!$("date").value) $("date").value = localDate(new Date());
      if (id === "filter") prefs.filter = $("filter").value;
      if (id === "conference")
        sessionStorage.setItem(
          `alanix-conference-${league}`,
          $("conference").value,
        );
      save();
      render();
    };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.day !== undefined) {
      $("date").value = day(localDate(new Date()), Number(d.day));
      render();
    }
    if (d.tab) {
      selectedTab = d.tab;
      render();
    }
    if (d.boxteam !== undefined) {
      boxTeam = Number(d.boxteam);
      render();
    }
    if (d.sort) {
      standSort =
        standSort?.type === d.sort
          ? { type: d.sort, dir: standSort.dir === "asc" ? "desc" : "asc" }
          : { type: d.sort, dir: ASCENDING.has(d.sort) ? "asc" : "desc" };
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
  document.addEventListener("change", (e) => {
    if (e.target.matches("select[data-nav]")) location.href = e.target.value;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(timer);
    else render();
  });
  render();
}
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
