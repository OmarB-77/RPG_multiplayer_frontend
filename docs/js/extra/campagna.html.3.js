// Pagina campagna: rinomina della campagna (solo il creatore). Il nome deve essere unico: lo controlla il database.
import { supabase } from "../config.js";
import { requireAuth, showMsg } from "../auth.js";

const id = new URLSearchParams(location.search).get("id");
const profile = await requireAuth();
if (id && profile) {
  try {
    await init();
  } catch (e) {
    console.error("Errore nella rinomina:", e);
  }
}

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

async function init() {
  const { data: c } = await supabase.from("campaigns").select("id, name, owner_id").eq("id", id).maybeSingle();
  if (!c || c.owner_id !== profile.id) return;
  const msg = document.getElementById("msg");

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
}
