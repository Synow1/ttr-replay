import { APP } from "../app";
import { getChProxyUrl, setChProxyUrl, SHARED_PROXY } from "../directory";
import { extractReplayId } from "../presets";
import { hasLive, loadKnown, meetMissing, recents, stars } from "./data";
import { cleanName, everyone, find, ladderRow, near, redraw } from "./find";
import { esc, num, replayLink } from "./format";
import type { Page } from "./page";

const enc = encodeURIComponent;
let wanted = false;
/** The box on the home page was tapped: the next search page opens ready to type in. */
export const wantTyping = () => void (wanted = true);

export async function searchPage(el: HTMLElement, page: Page) {
  el.innerHTML = `<form class="search" role="search"><input type="search" placeholder="닉네임 또는 리플레이 링크" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="닉네임 또는 리플레이 링크" /></form><div class="found"></div>
    <details class="card live" ${APP || SHARED_PROXY ? "hidden" : ""}><summary>모든 유저 실시간 조회 ${hasLive() ? "<b>켜짐</b>" : "(선택 설정)"}</summary>
      <p class="note">공식 API는 다른 사이트에서 바로 못 불러요. 개인 중계 서버(무료 Cloudflare Worker)를 만들어 주소를 넣으면 랭크 없는 유저까지 그 자리에서 조회돼요. 만드는 법은 <a href="https://github.com/Synow1/ttr-replay/blob/main/worker/ch-proxy.js" target="_blank" rel="noopener noreferrer">이 파일</a> 맨 위에 있어요.</p>
      <form class="proxy"><input type="url" placeholder="https://….workers.dev" value="${esc(getChProxyUrl())}" aria-label="중계 서버 주소" /><button class="btn">저장</button></form></details>`;
  const input = el.querySelector<HTMLInputElement>("input[type=search]")!;
  input.value = page.state.typed ?? "";
  const out = el.querySelector<HTMLElement>(".found")!;
  if (wanted || matchMedia("(pointer: fine)").matches) input.focus();
  wanted = false;
  el.querySelector(".proxy")!.addEventListener("submit", (e) => {
    e.preventDefault();
    setChProxyUrl(el.querySelector<HTMLInputElement>(".proxy input")!.value);
    el.querySelector(".live summary")!.innerHTML = `모든 유저 실시간 조회 ${hasLive() ? "<b>켜짐</b>" : "(선택 설정)"}`;
  });
  // Enter opens what stands first. It may come before the list of players does; it then counts once that is there
  let ready = false;
  let sent = false;
  const open = () => {
    const first = out.querySelector<HTMLAnchorElement>("a[href]");
    if (input.value.trim() && first) location.href = first.href;
  };
  el.querySelector(".search")!.addEventListener("submit", (e) => {
    e.preventDefault();
    if (ready) open();
    else sent = true;
  });
  const [l, others, before] = await everyone();
  if (!page.alive()) return;
  let known = before;
  let guess = 0;
  const rows = (names: string[]) => `<ol class="rows">${names.map((u) => ladderRow(l, known, u)).join("")}</ol>`;
  const block = (title: string, names: string[]) => (names.length ? `<section><h2 class="head">${title}</h2>${rows(names)}</section>` : "");
  const draw = () => {
    clearTimeout(guess);
    const raw = (page.state.typed = input.value.trim());
    const bare = /^([0-9a-f]{12}|[0-9a-f]{24})$/i.test(raw); // may be a nickname just as well
    const id = bare ? raw : /R:|[?&]r=/i.test(raw) ? extractReplayId(raw) : null;
    const replay = id ? `<a class="card goto" href="${replayLink("league", id)!.href}"><b>▶ 리플레이 열기</b><small>${esc(id)}</small></a>` : "";
    if (replay && !bare) return void (out.innerHTML = replay);
    const q = cleanName(raw);
    if (!q) {
      const mine = stars();
      out.innerHTML = raw
        ? `<p class="note pad">닉네임은 영문, 숫자, _, - 로만 돼 있어요.</p>`
        : block("즐겨찾기", mine) + block("최근 본 유저", recents().filter((u) => !mine.includes(u))) || `<p class="note pad">유저 ${num(l.size)}명 중에서 찾아요.${hasLive() ? " 목록에 없는 유저도 닉네임을 다 치면 찾아볼 수 있어요." : ""}</p>`;
      return;
    }
    const hits = find(l, others, q, 40);
    const exact = hits[0] === q;
    const ask = !exact && q.length >= 3 ? `<a class="card goto" href="#/u/${enc(q)}"><b>${esc(q)}</b><small>${hasLive() ? "테트리오에서 바로 찾아보기" : "이 닉네임 그대로 열기"}</small></a>` : "";
    const list = hits.length ? rows(hits) : `<p class="note pad">목록에는 없는 닉네임이에요.</p>`;
    out.innerHTML = `${replay}${hasLive() ? ask + list : list + ask}<div class="near"></div>`;
    if (!exact && hits.length < 3) guess = window.setTimeout(() => {
      const box = out.querySelector(".near");
      if (box) box.innerHTML = block("혹시 이 유저?", near(l, others, q).filter((u) => !hits.includes(u)));
    }, 150);
  };
  input.addEventListener("input", draw);
  draw();
  page.refresh = () => void loadKnown().then((k) => ((known = k), draw())); // someone was looked at or given a star
  ready = true;
  if (sent) open();
  void meetMissing([...stars(), ...recents()], page.alive, (u, k) => ((known = k), redraw(out, l, k, u)));
}
