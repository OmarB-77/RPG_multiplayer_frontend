// Pagina campagna (solo creatore): rinomina della campagna e strumenti di prova (archivia e ricomincia).
import { supabase } from "../config.js";
import { requireAuth, showMsg } from "../auth.js";

const id = new URLSearchParams(location.search).get("id");
const profile = await requireAuth();
if (id && profile) {
  try {
    await init();
  } catch (e) {
    console.error("Errore negli strumenti del creatore:", e);
  }
}

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

async function init() {
  const { data: c } = await supabase.from("campaigns").select("id, name, owner_id, status").eq("id", id).maybeSingle();
  if (!c || c.owner_id !== profile.id) return;
  const msg = document.getElementById("msg");

  // ----- Rinomina (il nome deve essere unico: lo controlla il database) -----
  const card = h("section", "card");
  card.append(h("h2", null, "Nome della campagna"));
  const input = h("input");
  input.type = "text";
  input.maxLength = 80;
  input.value = c.name;
  input.autocomplete = "off";
  const b = h("button", null, "Rinomina");
  b.type = "button";
  b.style.marginTop = "8px";
  card.append(input, b, h("p", "muted", "Il nome deve essere unico. Il nome finisce anche nelle istruzioni del Master: scegline uno coerente con l'ambientazione."));

  b.addEventListener("click", async () => {
    msg.hidden = true;
    const nome = input.value.trim();
    if (nome.length < 2) return showMsg(msg, "Il nome deve avere almeno 2 caratteri");
    b.disabled = true;
    const { data, error } = await supabase.rpc("rename_campaign", { p_campaign_id: id, p_name: nome });
    b.disabled = false;
    if (error) return showMsg(msg, error.message);
    input.value = data;
    document.getElementById("titolo").textContent = data;
    document.title = data + " - Cronache del Master";
    showMsg(msg, "Campagna rinominata", "ok");
  });

  const dopo = document.getElementById("card-info");
  if (dopo) dopo.after(card);
  else document.querySelector("main").prepend(card);

  // ----- Strumenti di prova: archivia la storia e ricomincia -----
  if (c.status !== "playing") return;
  const ct = h("section", "card");
  ct.append(h("h2", null, "Strumenti di prova"));
  ct.append(h("p", "muted", "Archivia la storia attuale e ne inizia una nuova, con gli stessi personaggi e lo stesso scheletro. La vecchia versione resta nel database (non la vede nessuno) per il confronto."));
  const et = h("input");
  et.type = "text";
  et.maxLength = 60;
  et.placeholder = "Etichetta della versione archiviata (facoltativa), per esempio: con revisore";
  et.autocomplete = "off";
  const r = h("button", "danger", "Archivia e ricomincia");
  r.type = "button";
  r.style.marginTop = "8px";
  r.addEventListener("click", async () => {
    msg.hidden = true;
    if (!confirm("Archiviare la storia attuale e ricominciare da capo? La vecchia versione resta salvata ma non sara' piu' visibile qui.")) return;
    r.disabled = true;
    const { error } = await supabase.rpc("reset_adventure", { p_campaign_id: id, p_label: et.value.trim() });
    if (error) {
      r.disabled = false;
      return showMsg(msg, error.message);
    }
    showMsg(msg, "Storia archiviata: ricarico la pagina, la scena d'apertura nuova compare tra pochi secondi", "ok");
    setTimeout(() => location.reload(), 1200);
  });
  ct.append(et, r);
  const anchor = document.getElementById("card-invito");
  if (anchor) anchor.before(ct);
  else document.querySelector("main").append(ct);
}
