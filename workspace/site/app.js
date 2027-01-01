const { endpoint, assets } = document.body.dataset;

const MESSAGES = {
  email: "Enter a valid email address, like you@example.com.",
  busy: "Too many signups from your network. Please try again in an hour.",
  full: "We've had a lot of signups today. Please try again tomorrow.",
};
const FALLBACK = "Something went wrong on our side. Please try again in a moment.";

async function call(path, body) {
  const res = await fetch(endpoint + path, {
    ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout?.(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error), { code: data.error });
  return data;
}

function solve(ticket) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(assets + "proof.js");
    worker.onmessage = ({ data }) => { worker.terminate(); resolve(data); };
    worker.onerror = (e) => { worker.terminate(); reject(e); };
    worker.postMessage(ticket);
  });
}

// Work starts when someone focuses a field, so it's usually done before they submit.
let pending;
function ticket() {
  if (!pending || Date.now() - pending.at > 8 * 60_000) {
    const ready = call("challenge").then(async (t) => ({ challenge: t.challenge, nonce: await solve(t) }));
    const mine = (pending = { at: Date.now(), ready });
    ready.catch(() => { if (pending === mine) pending = undefined; });
  }
  return pending.ready;
}

async function join(fields) {
  for (let attempt = 0; ; attempt++) {
    try {
      const t = await ticket();
      pending = undefined;
      return await call("join", { ...fields, ...t });
    } catch (e) {
      if (e.code !== "challenge" || attempt) throw e;
    }
  }
}

const forms = [...document.querySelectorAll(".signup")];
for (const form of forms) {
  const box = form.parentElement;
  const status = box.querySelector(".status");
  const input = form.elements.email;
  const button = form.querySelector("button");
  const label = button.textContent;
  const problem = (code) => {
    status.textContent = MESSAGES[code] ?? FALLBACK;
    if (code === "email") { input.setAttribute("aria-invalid", "true"); input.focus(); }
  };
  if (!endpoint) {
    button.disabled = true;
    status.textContent = "The waitlist opens soon.";
    continue;
  }
  input.addEventListener("focus", () => ticket().catch(() => {}));
  input.addEventListener("input", () => { input.removeAttribute("aria-invalid"); status.textContent = ""; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return problem("email");
    status.textContent = "";
    button.disabled = true;
    button.textContent = "Joining…";
    try {
      await join({ email, website: form.elements.website.value });
      for (const f of forms) {
        f.hidden = true;
        f.parentElement.classList.add("done");
        f.parentElement.querySelector(".status").textContent = "You're on the list. We'll email you when there's a spot.";
      }
    } catch (err) {
      button.disabled = false;
      button.textContent = label;
      problem(err.code);
    }
  });
}

for (const link of document.querySelectorAll('a[href^="#join"]'))
  link.addEventListener("click", (e) => {
    const target = document.querySelector(link.hash);
    e.preventDefault();
    target.scrollIntoView({ block: "center" });
    target.querySelector("input")?.focus({ preventScroll: true });
  });

function openHash() {
  const d = location.hash && document.getElementById(location.hash.slice(1));
  if (d instanceof HTMLDetailsElement) d.open = true;
}
addEventListener("hashchange", openHash);
document.querySelectorAll('a[href="#privacy"]').forEach((a) =>
  a.addEventListener("click", () => (document.getElementById("privacy").open = true)),
);
openHash();

const tabs = [...document.querySelectorAll('[role="tab"]')];
function select(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => select(tab));
  tab.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    select(next);
    next.focus();
  });
});

// A preview of the chat bar. Nothing typed here leaves the page.
const chat = document.querySelector(".chat");
const pick = chat.querySelector(".pick");
const menu = chat.querySelector(".menu");
const options = [...menu.querySelectorAll('[role="option"]')];
const text = chat.querySelector("input");
const sent = chat.querySelector(".sent");
const feed = document.querySelector(".feed");
let bot = options[0];

const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
const icon = (size) => {
  const i = bot.querySelector("img").cloneNode();
  i.width = i.height = size;
  return i;
};

function toggle(open) {
  menu.hidden = !open;
  pick.setAttribute("aria-expanded", open);
  if (open) bot.focus({ preventScroll: true });
}
function choose(option) {
  bot = option;
  const { name, ask } = option.dataset;
  for (const o of options) o.setAttribute("aria-selected", o === option);
  pick.querySelector("img").src = option.querySelector("img").src;
  pick.querySelector("span").textContent = name;
  pick.setAttribute("aria-label", `Switch bot or provider. ${name} selected`);
  text.placeholder = ask;
  sent.replaceChildren();
  toggle(false);
  pick.focus({ preventScroll: true });
}
pick.addEventListener("click", () => toggle(menu.hidden));
for (const o of options) o.addEventListener("click", () => choose(o));
document.addEventListener("click", (e) => {
  if (chat.contains(e.target)) return;
  toggle(false);
  sent.replaceChildren();
});
chat.addEventListener("focusout", (e) => {
  if (e.relatedTarget && !chat.contains(e.relatedTarget)) toggle(false);
});
chat.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  toggle(false);
  sent.replaceChildren();
  pick.focus({ preventScroll: true });
});
menu.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const i = options.indexOf(document.activeElement);
  options[(i + step + options.length) % options.length].focus();
});
chat.querySelector("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const { name, provider, ask, say, doing } = bot.dataset;
  const typed = text.value.trim();
  const note = typed ? "Getting started" : doing;
  text.value = "";
  sent.replaceChildren(
    el("header", "", icon(20), name, el("span", "", provider === name ? "Preview" : `${provider} · Preview`)),
    el("p", "me", typed || ask),
    el("p", "", typed ? "On it. I'll start from this page and report back here." : say),
    el("p", "prog", el("i"), note),
  );
  feed.append(el("div", "bubble", icon(28), el("div", "", el("b", "", name), note)));
  while (feed.children.length > 3) feed.firstElementChild.remove();
});
