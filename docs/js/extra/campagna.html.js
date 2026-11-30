// Pagina campagna: ambientazione e tono, preparazione dell'avventura, vista admin dello scheletro.
import { supabase } from "../config.js";
import { requireAuth, showMsg } from "../auth.js";

const id = new URLSearchParams(location.search).get("id");
const profile = await requireAuth();
if (id && profile) await init();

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
    .select("id, status, owner_id, setting_notes, prep_started_at, prep_done_at").eq("id", id).maybeSingle();
  if (!c) return;
  const owner = c.owner_id === profile.id;
  const aperta = ["setup", "characters", "preparing"].includes(c.status);
  const inCorso = c.status === "preparing" && c.prep_started_at && Date.now() - new Date(c.prep_started_at).getTime() < 5 * 60000;
  const pronta = c.status === "preparing" && c.prep_done_at && !inCorso;

  setTimeout(() => {
    const s = document.getElementById("stato");
    if (s && c.status === "preparing") s.textContent = pronta ? "Avventura preparata" : "Preparazione dell'avventura";
  }, 1500);

  // ----- Ambientazione e tono -----
  const cs = h("section", "card");
  cs.append(h("h2", null, "Ambientazione e tono"));
  if (owner && aperta) {
    const t = h("textarea");
    t.rows = 3;
    t.maxLength = 2000;
    t.value = c.setting_notes || "";
    t.placeholder = "Facoltativo: per esempio horror gotico, oppure fantascienza cupa. Se lo lasci vuoto il Master lo ricava dai personaggi.";
    t.style.cssText = "width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font:inherit";
    const b = h("button", null, "Salva");
    b.style.marginTop = "8px";
    b.type = "button";
    b.addEventListener("click", async () => {
      const { error } = await supabase.rpc("set_campaign_setting", { p_campaign_id: id, p_text: t.value });
      showMsg(msg, error ? error.message : "Ambientazione salvata", error ? "err" : "ok");
    });
    cs.append(t, b);
  } else {
    cs.append(h("p", "muted", c.setting_notes || "Non indicata: il Master la ricava dai personaggi."));
  }
  anchor.before(cs);

  // ----- Preparazione -----
  if (!["characters", "preparing"].includes(c.status)) return;
  const cp = h("section", "card");
  cp.append(h("h2", null, "Preparazione dell'avventura"));
  const { data: rd } = await supabase.rpc("campaign_readiness", { p_campaign_id: id });
  const tot = rd ? rd.total : 0;
  const pr = rd ? rd.ready : 0;
  const nota = h("p", "muted");
  nota.textContent = inCorso ? "Il cronista e il Master stanno preparando l'avventura..."
    : pronta ? "Scheletro pronto: lo conosce solo il Master. L'avvio della partita arriva nel prossimo aggiornamento."
    : "Personaggi pronti: " + pr + " su " + tot + ". Quando lo sono tutti, il creatore puo' avviare la preparazione.";
  cp.append(nota);
  if (owner) {
    const b = h("button", null, pronta ? "Rigenera lo scheletro" : "Prepara l'avventura");
    b.type = "button";
    b.disabled = inCorso || !(tot > 0 && pr === tot);
    b.addEventListener("click", async () => {
      b.disabled = true;
      nota.textContent = "Preparazione in corso: puo' richiedere fino a un minuto...";
      const { data, error } = await supabase.functions.invoke("prepare", { body: { campaign_id: id } });
      if (error) {
        let t = "Preparazione non riuscita. Riprova tra poco.";
        try { const j = await error.context.json(); if (j && j.error) t = j.error; } catch (_) {}
        showMsg(msg, t);
      } else if (data && data.state && data.state !== "started") {
        showMsg(msg, data.state === "in_progress" ? "Una preparazione e' gia' in corso" : "Preparazione non disponibile ora");
      } else {
        showMsg(msg, "Avventura preparata", "ok");
      }
      setTimeout(() => location.reload(), 1200);
    });
    cp.append(b);
  }

  // ----- Vista admin (debug) -----
  if (profile.role === "admin" && pronta) {
    const d = h("button", "secondary", "Mostra scheletro (debug admin)");
    d.type = "button";
    d.style.marginLeft = "8px";
    const out = h("div");
    out.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin-top:12px";
    out.hidden = true;
    d.addEventListener("click", async () => {
      if (!out.hidden) { out.hidden = true; d.textContent = "Mostra scheletro (debug admin)"; return; }
      if (!confirm("Attenzione: spoiler. Stai per leggere lo scheletro segreto dell'avventura. Continuare?")) return;
      const { data, error } = await supabase.rpc("get_adventure_plan", { p_campaign_id: id });
      if (error || !data) return showMsg(msg, error ? error.message : "Nessuno scheletro disponibile");
      out.textContent = data.skeleton_md + "\n\n--- DOSSIER ---\n" + JSON.stringify(data.dossiers, null, 2);
      out.hidden = false;
      d.textContent = "Nascondi scheletro";
    });
    cp.append(d, out);
  }
  anchor.before(cp);
}
