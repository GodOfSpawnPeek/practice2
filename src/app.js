import { FAQ } from "./faq.js";

const STORAGE_KEY = "faq_chat_history_v1";
const SIMILAR_LIMIT = 5;

const $chat = document.getElementById("chat");
const $similar = document.getElementById("similar");
const $form = document.getElementById("form");
const $input = document.getElementById("input");
const $clearBtn = document.getElementById("clearBtn");
const $quick = document.getElementById("quick");

function nowISO() {
  return new Date().toISOString();
}

function formatTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function escapeHTML(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeText(s) {
  return String(s)
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(s) {
  const raw = normalizeText(s);
  if (!raw) return [];

  const stop = new Set([
    "и",
    "в",
    "во",
    "на",
    "по",
    "а",
    "но",
    "или",
    "что",
    "это",
    "как",
    "где",
    "когда",
    "ли",
    "я",
    "мы",
    "вы",
    "он",
    "она",
    "они",
    "мне",
    "моя",
    "мой",
    "меня",
    "у",
    "за",
    "для",
    "с",
    "со",
    "от",
    "до",
    "про",
    "все",
    "всё",
  ]);

  return raw
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .filter((t) => !stop.has(t));
}

function unique(arr) {
  return [...new Set(arr)];
}

function scoreFAQ(queryTokens, entry) {
  const qTokens = tokenize(entry.q);
  const aTokens = tokenize(entry.a);
  const tagTokens = Array.isArray(entry.tags) ? entry.tags.flatMap((t) => tokenize(t)) : [];

  const qSet = new Set(qTokens);
  const aSet = new Set(aTokens);
  const tagSet = new Set(tagTokens);

  let score = 0;
  let matched = [];

  for (const t of queryTokens) {
    if (qSet.has(t)) {
      score += 3;
      matched.push(t);
      continue;
    }
    if (tagSet.has(t)) {
      score += 2;
      matched.push(t);
      continue;
    }
    if (aSet.has(t)) {
      score += 1;
      matched.push(t);
    }
  }

  return { score, matched: unique(matched) };
}

function pickSimilar(query) {
  const queryTokens = unique(tokenize(query));
  if (queryTokens.length === 0) {
    return {
      queryTokens,
      best: null,
      similar: [],
    };
  }

  const scored = FAQ.map((entry, idx) => {
    const r = scoreFAQ(queryTokens, entry);
    return { entry, idx, score: r.score, matched: r.matched };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const best = scored[0] ?? null;
  const similar = scored.slice(0, SIMILAR_LIMIT);

  return { queryTokens, best, similar };
}

function isConfident(best, queryTokens) {
  if (!best) return false;
  const minScore = 5; // примерно: 2 совпадения в вопросе (2*3=6) или 1 в вопросе + теги/ответ
  const ratio = best.score / Math.max(1, queryTokens.length);
  return best.score >= minScore || ratio >= 2.7;
}

function highlight(text, tokens) {
  const safe = escapeHTML(text);
  const goodTokens = unique(tokens).filter((t) => t.length >= 2);
  if (goodTokens.length === 0) return safe;

  // Длинные токены — важнее (чтобы не подсвечивать частично)
  goodTokens.sort((a, b) => b.length - a.length);

  let out = safe;
  for (const t of goodTokens) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=[^\\p{L}\\p{N}]|$)`, "giu");
    out = out.replace(re, (m, p1, p2) => `${p1}<mark>${p2}</mark>`);
  }
  return out;
}

function scrollChatToBottom() {
  $chat.scrollTop = $chat.scrollHeight;
}

function renderMessages(messages) {
  $chat.innerHTML = messages
    .map((m) => {
      const roleLabel = m.role === "user" ? "Вы" : "Бот";
      const cls = m.role === "user" ? "msg msg--user" : "msg msg--bot";
      return `
        <div class="${cls}">
          <div class="msg__meta">
            <span class="msg__role">${roleLabel}</span>
            <span class="msg__time">${escapeHTML(formatTime(m.ts))}</span>
          </div>
          <div class="bubble">${escapeHTML(m.text)}</div>
        </div>
      `;
    })
    .join("");

  scrollChatToBottom();
}

function renderSimilar(similar, queryTokens) {
  if (!similar || similar.length === 0) {
    $similar.innerHTML = `<div class="similar__empty">Пока нет похожих вопросов — задайте вопрос или нажмите быстрые кнопки ниже.</div>`;
    return;
  }

  $similar.innerHTML = similar
    .map((item) => {
      const q = item.entry.q;
      const htmlQ = highlight(q, queryTokens);
      return `
        <button class="similar__item" type="button" data-q="${escapeHTML(q)}" role="listitem">
          <div class="similar__q">${htmlQ}</div>
        </button>
      `;
    })
    .join("");
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((m) => m && (m.role === "user" || m.role === "bot") && typeof m.text === "string" && typeof m.ts === "string")
      .slice(-200);
  } catch {
    return null;
  }
}

function saveHistory(messages) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-200)));
  } catch {
  }
}

let state = {
  messages: [],
  lastQueryTokens: [],
};

function addMessage(role, text) {
  state.messages.push({ role, text, ts: nowISO() });
  renderMessages(state.messages);
  saveHistory(state.messages);
}

function botGreeting() {
  addMessage(
    "bot",
    "Привет! Я отвечаю по локальной базе FAQ.\n\nСпросите, например:\n- Как восстановить пароль?\n- Как отменить подписку?\n- Как связаться с поддержкой?\n\nПосле каждого вопроса я покажу «Похожие вопросы» — их можно кликать."
  );
}

function handleUserQuery(text) {
  const query = String(text || "").trim();
  if (!query) return;

  addMessage("user", query);

  const { queryTokens, best, similar } = pickSimilar(query);
  state.lastQueryTokens = queryTokens;
  renderSimilar(similar, queryTokens);

  if (!best) {
    addMessage("bot", "Похоже, я не нашёл совпадений в базе. Попробуйте переформулировать вопрос или выберите вариант из похожих.");
    return;
  }

  const confident = isConfident(best, queryTokens);
  if (confident) {
    addMessage("bot", best.entry.a);
  } else {
    addMessage(
      "bot",
      "Я не уверен, что нашёл точный ответ. Вот несколько похожих вопросов справа — кликните по подходящему, и я отвечу точнее."
    );
  }
}

function renderQuickButtons() {
  const quickQuestions = [
    "Как зарегистрироваться в сервисе?",
    "Я забыл пароль. Как восстановить доступ?",
    "Почему не приходит письмо с подтверждением?",
    "Какие способы оплаты поддерживаются?",
    "Как отменить подписку?",
    "Как вернуть деньги за подписку?",
    "Как включить тёмную тему?",
    "Как связаться с поддержкой?",
  ];

  $quick.innerHTML = quickQuestions
    .map((q) => `<button class="chip" type="button" data-q="${escapeHTML(q)}">${escapeHTML(q)}</button>`)
    .join("");
}

function init() {
  renderQuickButtons();

  const history = loadHistory();
  if (history && history.length > 0) {
    state.messages = history;
    renderMessages(state.messages);
    renderSimilar([], []);
  } else {
    state.messages = [];
    renderMessages(state.messages);
    renderSimilar([], []);
    botGreeting();
  }

  $form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $input.value;
    $input.value = "";
    handleUserQuery(text);
    $input.focus();
  });

  $input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $form.requestSubmit();
    }
  });

  $similar.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("button[data-q]");
    if (!btn) return;
    const q = btn.getAttribute("data-q") || "";
    handleUserQuery(q);
  });

  $quick.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("button[data-q]");
    if (!btn) return;
    const q = btn.getAttribute("data-q") || "";
    handleUserQuery(q);
  });

  $clearBtn.addEventListener("click", () => {
    const ok = window.confirm("Очистить историю диалога? Это действие нельзя отменить.");
    if (!ok) return;

    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    state.messages = [];
    renderMessages(state.messages);
    renderSimilar([], []);
    addMessage("bot", "История очищена. Можете задать новый вопрос.");
  });
}

init();

