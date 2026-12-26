// Pagina campagna: avvio dell'avventura e area di gioco (racconto, round, azioni, dadi).
import { supabase } from "../config.js";
import { requireAuth, showMsg } from "../auth.js";

const FIELD = "width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font:inherit";
const id = new URLSearchParams(location.search).get("id");
const profile = await requireAuth();
if (id && profile) {
  try {
    await init();
  } catch (e) {
    console.error("Errore nella partita:", e);
    const m = document.getElementById("msg");
    if (m) showMsg(m, "Errore nel caricare l'area di gioco: " + (e && e.message ? e.message : e));
  }
}

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

async function init() {
  const msg = document.getElementById("msg");
  const anchor = document.getElementById("card-invito");
  const { data: c } = await supabase.from("campaigns")
    .select("id, status, owner_id, prep_started_at, prep_done_at, round_minutes").eq("id", id).maybeSingle();
  if (!c) return;
  const owner = c.owner_id === profile.id;

  // Durante la partita la chat privata passa dal motore della partita: vede il racconto comune,
  // il round in corso e lo scheletro, e cio' che il giocatore le dice viene considerato nel round successivo.
  // Nota: supabase.functions crea un oggetto nuovo a ogni accesso, quindi va sostituito con uno stabile.
  if (c.status === "playing") {
    const base = supabase.functions;
    const originale = base.invoke.bind(base);
    const instradata = {
      invoke: (name, opts) =>
        name === "engine" && opts && opts.body && opts.body.action === "private_chat"
          ? originale("play", { body: { action: "private_chat", campaign_id: opts.body.campaign_id } })
          : originale(name, opts),
    };
    Object.defineProperty(supabase, "functions", { get: () => instradata, configurable: true });
  }

  // Aggiorna i testi che promettevano "nei prossimi aggiornamenti".
  setTimeout(() => {
    for (const p of document.querySelectorAll("p.muted")) {
      if (p.textContent.includes("prossimo aggiornamento")) p.textContent = "Scheletro pronto: lo conosce solo il Master. Per iniziare usa il pulsante «Inizia l'avventura».";
      else if (p.textContent.includes("prossimi aggiornamenti")) p.textContent = "Dopo la creazione dei personaggi il Master prepara l'avventura, poi si gioca a round.";
      else if (c.status === "playing" && p.textContent.includes("Solo tu e il Master leggete")) p.textContent = "Solo tu e il Master leggete questa conversazione. E' lo stesso racconto visto da te: puoi chiedere chiarimenti o dire cosa sa il tuo personaggio, ma le azioni vanno inviate nel round.";
    }
  }, 1500);

  async function errText(er, fallback) {
    let t = fallback;
    try { const j = await er.context.json(); if (j && j.error) t = j.error; } catch (_) {}
    return t;
  }

  // ----- Avvio dell'avventura -----
  if (c.status === "preparing" && c.prep_done_at && !c.prep_started_at) {
    const cs = h("section", "card");
    cs.append(h("h2", null, "Inizia l'avventura"));
    if (owner) {
      cs.append(h("p", "muted", "Scegli il ritmo: i giocatori inviano la propria azione, poi il Master risponde. Il round si chiude appena tutti hanno agito, oppure alla scadenza della finestra."));
      const sel = h("select");
      sel.style.cssText = FIELD;
      for (const [v, t] of [["10", "In diretta: finestra di 10 minuti per round"], ["1440", "A distanza: finestra di 24 ore per round"]]) {
        const o = h("option", null, t);
        o.value = v;
        sel.append(o);
      }
      const b = h("button", null, "Inizia l'avventura");
      b.type = "button";
      b.style.marginTop = "10px";
      b.addEventListener("click", async () => {
        b.disabled = true;
        b.textContent = "Il Master prepara la scena d'apertura...";
        const { error } = await supabase.rpc("start_adventure", { p_campaign_id: id, p_round_minutes: Number(sel.value) });
        if (error) { b.disabled = false; b.textContent = "Inizia l'avventura"; return showMsg(msg, error.message); }
        const r = await supabase.functions.invoke("play", { body: { campaign_id: id } });
        if (r.error) showMsg(msg, await errText(r.error, "La scena d'apertura non e' ancora pronta: riapri la pagina tra poco."));
        location.reload();
      });
      cs.append(sel, b);
    } else {
      cs.append(h("p", "muted", "L'avventura e' pronta: aspetta che il creatore la inizi."));
    }
    anchor.before(cs);
  }

  // ----- Partita -----
  if (c.status !== "playing") return;
  const cp = h("section", "card");
  cp.append(h("h2", null, "Partita"));
  const racconto = h("div");
  racconto.style.cssText = "max-height:60vh;overflow-y:auto;margin-bottom:10px";
  const dadiBox = h("div");
  const info = h("p", "muted", "Caricamento...");
  const ta = h("textarea");
  ta.rows = 3;
  ta.maxLength = 2000;
  ta.placeholder = "Cosa fa il tuo personaggio?";
  ta.style.cssText = FIELD;
  const lab = h("label");
  const chk = h("input");
  chk.type = "checkbox";
  chk.style.cssText = "width:auto;margin-right:8px";
  lab.append(chk, document.createTextNode("Non faccio niente / sto a guardare"));
  const inv = h("button", null, "Invia azione");
  inv.type = "button";
  inv.style.marginTop = "8px";
  cp.append(racconto, dadiBox, info, ta, lab, inv);
  anchor.before(cp);

  const stile = h("style");
  stile.textContent = "@keyframes gira{to{transform:rotate(360deg)}} .gira{display:inline-block;animation:gira .6s linear infinite}";
  document.head.append(stile);

  chk.addEventListener("change", () => { ta.disabled = chk.checked; });

  const fmt = (ts) => new Date(ts).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  let st = { open: false };
  let nMsg = 0;
  let advancing = false;
  let lastTry = 0;
  let compilato = false;
  let dadi = [];
  const nomi = {};

  // Nomi dei giocatori, per le schede dei tiri.
  try {
    const { data: mem } = await supabase.from("campaign_members").select("user_id").eq("campaign_id", id);
    const uids = (mem || []).map((m) => m.user_id);
    const { data: profs } = uids.length ? await supabase.from("profiles").select("id, display_name").in("id", uids) : { data: [] };
    for (const p of profs || []) nomi[p.id] = p.display_name;
  } catch (_) {}

  async function loadMessages() {
    const { data } = await supabase.from("messages").select("id, author_type, content, meta")
      .eq("campaign_id", id).eq("channel", "main").order("created_at", { ascending: true }).limit(300);
    nMsg = data ? data.length : 0;
    const stava = racconto.scrollHeight - racconto.scrollTop - racconto.clientHeight < 80;
    racconto.replaceChildren();
    for (const m of data || []) {
      const b = h("div", "bolla " + (m.author_type === "dm" ? "dm" : "pl"));
      // Ritmo scelto dal Master per questo round (azione o calma), salvato in meta.mode.
      const modo = m.author_type === "dm" && m.meta && (m.meta.mode === "azione" || m.meta.mode === "calma") ? " · " + m.meta.mode : "";
      const chi = h("div", "chi", (m.author_type === "dm" ? "Master" : "Giocatore") + modo);
      b.append(chi, h("div", null, m.content));
      racconto.append(b);
    }
    if (stava) racconto.scrollTop = racconto.scrollHeight;
  }

  // ----- Dadi (motori: d20 alto, tiro sotto, riserva di d10) -----
  const segno = (n) => (n >= 0 ? "+" : "") + n;

  async function loadDice() {
    const { data } = await supabase.from("dice_requests")
      .select("id, user_id, skill, kind, dice, modifier, adv, damage_dice, damage_modifier, engine, target, pool, status, result, used, created_at")
      .eq("campaign_id", id).order("created_at", { ascending: false }).limit(12);
    dadi = data || [];
  }

  async function tira(d, btn) {
    msg.hidden = true;
    btn.disabled = true;
    const giro = h("span", "gira", "🎲");
    btn.replaceChildren(giro, document.createTextNode(" Tiro..."));
    const [r] = await Promise.all([
      supabase.functions.invoke("roll", { body: { request_id: d.id } }),
      new Promise((ok) => setTimeout(ok, 700)),
    ]);
    if (r.error) {
      showMsg(msg, await errText(r.error, "Tiro non riuscito: riprova."));
    }
    await loadDice();
    paintDice();
    paintStatus();
    // Se hanno tirato tutti, il Master riprende subito la narrazione.
    if (!advancing && !dadi.some((x) => x.status === "pending")) await tick();
  }

  const nomeProva = (d) => (d.kind === "attacco" ? "Tiro per colpire" : "Prova") + (d.skill ? " (" + d.skill + ")" : "");
  const dannoPrev = (d) => {
    if (!d.damage_dice) return "";
    if (d.engine === "pool_success") return " · se colpisci: tiro dei danni (" + d.damage_dice + ")";
    return " · se colpisci: " + d.damage_dice + (d.damage_modifier ? segno(d.damage_modifier) : "");
  };

  // Testo della scheda prima del tiro.
  function testoPrima(d) {
    if (d.engine === "roll_under") return nomeProva(d) + ": " + d.dice + " sotto " + d.target + dannoPrev(d);
    if (d.engine === "pool_success") return nomeProva(d) + ": " + d.pool + " dadi (d10)" + dannoPrev(d);
    return nomeProva(d) + ": d20" + segno(d.modifier) + (d.adv ? " con " + d.adv : "") + dannoPrev(d);
  }

  // Testo della scheda dopo il tiro (e dopo l'eventuale danno).
  function testoDopo(d) {
    const t = d.result && d.result.tiro;
    const att = d.kind === "attacco";
    let s = nomeProva(d) + ": ";
    if (d.engine === "roll_under") {
      s += "tiro " + (t.dadi.length > 1 ? t.dadi.join("+") + " = " : "") + t.totale + " contro " + t.bersaglio;
      if (att) s += t.fallimento_critico ? " · Mancato (fallimento critico)" : t.successo ? (t.critico ? " · COLPO CRITICO!" : " · Colpito!") : " · Mancato";
      else s += t.fallimento_critico ? " · FALLIMENTO CRITICO" : t.successo ? (t.critico ? " · SUCCESSO CRITICO!" : " · riuscito (margine " + t.margine + ")") : " · fallito";
      if (d.result.danno) s += " · danno " + d.result.danno.totale;
    } else if (d.engine === "pool_success") {
      s += "dadi " + (t.dadi.length ? t.dadi.join(" ") : "nessuno") + " → " + t.successi + (t.successi === 1 ? " successo" : " successi");
      if (t.disastro) s += " · DISASTRO!";
      else if (att) s += t.successo ? " · Colpito!" : " · Mancato";
      else s += t.successo ? "" : " · fallito";
      if (d.result.danno) s += " · danno: " + d.result.danno.livelli + (d.result.danno.livelli === 1 ? " livello" : " livelli");
    } else {
      s += "dado " + t.scelto + segno(t.modificatore) + " = " + t.totale;
      if (att) s += t.fallimento_critico ? " · Mancato (1 naturale)" : t.successo ? (t.critico ? " · COLPO CRITICO!" : " · Colpito!") : " · Mancato";
      if (d.result.danno) s += " · danno " + d.result.danno.totale;
    }
    return s;
  }

  function paintDice() {
    dadiBox.replaceChildren();
    for (const d of dadi.filter((x) => !x.used).reverse()) {
      const mio = d.user_id === profile.id;
      const nome = mio ? "Tu" : (nomi[d.user_id] || "Un giocatore");
      const t = d.result && d.result.tiro;
      const fase = d.result && d.result.fase;
      const card = h("div", "bolla dm");
      card.style.cssText = "border-style:dashed;margin:8px 0";
      card.append(h("div", "chi", "🎲 " + nome));
      let testo = "";
      let azione = null;
      if (d.status === "pending" && !t) {
        testo = testoPrima(d);
        if (mio) azione = d.engine === "pool_success" ? "🎲 Tira " + d.pool + "d10" : d.engine === "roll_under" ? "🎲 Tira " + d.dice : "🎲 Tira";
      } else if (d.status === "pending" && t && fase === "danno") {
        testo = testoDopo(d);
        if (mio) azione = "🎲 Tira il danno" + (t.critico ? " (colpo critico)" : "");
      } else if (t) {
        testo = testoDopo(d);
      }
      card.append(h("div", null, testo));
      if (azione) {
        const b = h("button", null, azione);
        b.type = "button";
        b.style.marginTop = "6px";
        b.addEventListener("click", () => tira(d, b));
        card.append(b);
      } else if (d.status === "pending") {
        card.append(h("div", "muted", "In attesa del tiro..."));
      }
      dadiBox.append(card);
    }
  }

  function paintStatus() {
    const inAttesa = dadi.some((x) => x.status === "pending");
    if (!st.open) {
      if (inAttesa) { info.textContent = "Il Master aspetta i tiri di dado: il racconto riprende quando hanno tirato tutti."; return; }
      info.textContent = nMsg ? "Il Master sta preparando il prossimo round..." : "Il Master sta preparando la scena d'apertura...";
      return;
    }
    const mine = st.mine;
    info.textContent = "Round " + st.number + " · hanno agito " + st.acted + " su " + st.total + " · scade " + fmt(st.deadline_at) +
      (mine ? " · la tua scelta e' registrata: puoi cambiarla finche' il round e' aperto" : "");
    if (mine && !compilato) {
      compilato = true;
      chk.checked = mine.kind === "pass";
      ta.disabled = chk.checked;
      ta.value = mine.kind === "action" ? mine.content : "";
    }
  }

  async function loadStatus() {
    const { data } = await supabase.rpc("round_status", { p_campaign_id: id });
    st = data || { open: false };
    await loadDice();
    paintDice();
    paintStatus();
  }

  async function advance() {
    if (advancing) return;
    advancing = true;
    lastTry = Date.now();
    info.textContent = "Il Master sta scrivendo...";
    const { error } = await supabase.functions.invoke("play", { body: { campaign_id: id } });
    if (error) showMsg(msg, await errText(error, "Il Master non risponde in questo momento: riprovo tra poco."));
    advancing = false;
    compilato = false;
    ta.value = "";
    chk.checked = false;
    ta.disabled = false;
    await refresh();
  }

  async function refresh() {
    await loadMessages();
    await loadStatus();
  }

  // Se il round si puo' chiudere (tutti hanno agito o la finestra e' scaduta), o manca la scena d'apertura, chiede al Master.
  // Con tiri di dado in attesa il Master si ferma: riprende da solo quando hanno tirato tutti (o alla scadenza, con tiro automatico).
  async function tick() {
    if (advancing) return;
    await refresh();
    const scaduto = st.open && Date.now() >= new Date(st.deadline_at).getTime();
    const completo = st.open && st.total > 0 && st.acted >= st.total;
    const inAttesa = dadi.some((x) => x.status === "pending");
    const finestra = (c.round_minutes || 1440) * 60000 + 5000;
    const dadiScaduti = dadi.some((x) => x.status === "pending" && Date.now() > new Date(x.created_at).getTime() + finestra);
    const serve = (!st.open && (!inAttesa || dadiScaduti)) || scaduto || completo;
    if (serve && Date.now() - lastTry > 8000) await advance();
  }

  inv.addEventListener("click", async () => {
    msg.hidden = true;
    inv.disabled = true;
    const { data, error } = await supabase.rpc("submit_action", { p_campaign_id: id, p_content: chk.checked ? "" : ta.value, p_pass: chk.checked });
    inv.disabled = false;
    if (error) return showMsg(msg, error.message);
    st = data;
    paintStatus();
    showMsg(msg, "Azione registrata", "ok");
    if (st.open && st.total > 0 && st.acted >= st.total) await advance();
  });

  await tick();
  setInterval(tick, 12000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
}
