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
let bot = options[0];

const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
function toggle(open) {
  menu.hidden = !open;
  pick.setAttribute("aria-expanded", open);
  if (open) sent.replaceChildren();
}
function choose(option) {
  bot = option;
  for (const o of options) {
    o.setAttribute("aria-selected", o === option);
    o.tabIndex = o === option ? 0 : -1;
  }
  pick.querySelector("img").src = option.querySelector("img").src;
  pick.querySelector("span").textContent = option.dataset.name;
  pick.setAttribute("aria-label", `Choose an agent. ${option.dataset.name} selected`);
  text.placeholder = option.dataset.ask;
}
pick.addEventListener("click", () => {
  toggle(menu.hidden);
  if (!menu.hidden) bot.focus({ preventScroll: true });
});
for (const o of options) o.addEventListener("click", () => choose(o));
chat.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !menu.hidden) {
    toggle(false);
    pick.focus({ preventScroll: true });
  }
});
menu.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const next = options[(options.indexOf(bot) + step + options.length) % options.length];
  choose(next);
  next.focus({ preventScroll: true });
});
chat.querySelector("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const { name, ask, say } = bot.dataset;
  const typed = text.value.trim();
  text.value = "";
  toggle(false);
  sent.replaceChildren(
    el("p", "me", typed || ask),
    el("div", "them", bot.querySelector("img").cloneNode(), el("p", "", el("b", "", name), typed ? "On it. I'll start from this page." : say)),
  );
});
