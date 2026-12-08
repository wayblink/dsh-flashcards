/**
 * Browser half of dsh-flashcards.
 *
 * One right-Sidebar tab ("闪卡" / "Flashcards") lists decks, and one root-scoped
 * `shell.overlay` entry is the full-screen player. Everything here is hand-written:
 * React comes from the module table, there is no build step and no third-party
 * import. Styles use DSH theme tokens so light/dark follow the host.
 *
 * Generation is deliberately not here: the model writes the cards into the
 * `flashcards` tool, the Host stores them, and this file only lists and plays them.
 */

window.__ModuleLoader__.load({
  id: "dsh-flashcards",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const {
      useCallback,
      useEffect,
      useMemo,
      useRef,
      useState,
      useSyncExternalStore,
    } = React;

    // The player must sit above the right sidebar's fullscreen (40) and floating
    // (60) panels. `shell.overlay` is rendered inside the frame's overlay layer,
    // whose own stacking context cannot escape them, so the player is portalled
    // to <body>; ReactDOM is part of the shell's shared module table.
    let createPortal = null;
    try {
      const ReactDOM = require("react-dom");
      createPortal = typeof ReactDOM.createPortal === "function" ? ReactDOM.createPortal : null;
    } catch {
      // A shell without ReactDOM keeps the in-frame overlay rather than failing
      // the whole tab; the panel still works, the player may sit under a
      // fullscreen sidebar.
    }

    const NS = "dsh-flashcards";
    const TAB_KIND = "dsh-flashcards";
    const TAB_ID = "dsh-flashcards/panel";
    const OVERLAY_ID = "dsh-flashcards/player";
    const BASE = "/api/dsh-flashcards";
    const POLL_MS = 2000;
    const SWIPE_THRESHOLD = 60;

    // ---------------------------------------------------------------- locale

    const DICTS = {
      zh: {
        tabTitle: "闪卡",
        guideTitle: "闪卡",
        guideDescription: "把对话或文档变成可滑动的记忆卡片，随时续看。",
        refresh: "刷新",
        loading: "加载中…",
        loadFailed: "加载失败：{message}",
        retry: "重试",
        emptyTitle: "还没有卡组",
        emptyHint: "在对话里说「把刚才这段做成 8 张闪卡」，模型会调用 flashcards 工具保存。",
        copyPrompt: "复制生成提示词",
        copied: "已复制",
        copyFailed: "复制失败，请手动输入提示词",
        generatePrompt:
          "把刚才这段对话做成 8 张闪卡，调用 flashcards 工具保存。一张卡只放一个回忆点：正面是问题或术语，背面是一两句话的答案；尽量附一句原文摘录。",
        cardsCount: "{count} 张",
        notStarted: "未开始",
        allKnown: "全部记住",
        knownProgress: "记住 {known}/{total}",
        againProgress: "没记住 {again}",
        delete: "删除",
        confirmDelete: "确认删除",
        cancel: "取消",
        deleting: "删除中…",
        dialogLabel: "闪卡播放器",
        close: "关闭",
        progress: "第 {index} / {total} 张",
        shuffle: "打乱",
        ordered: "顺序",
        onlyMissed: "只看没记住（{count}）",
        showAll: "看全部",
        noMissed: "没有没记住的卡",
        noMissedHint: "这组卡都记住了，或者还没有标记。",
        noCards: "这组没有卡片",
        emptyDeckHint: "回到对话里重新生成一组。",
        frontHint: "点击卡片翻面",
        backHint: "左右滑切换卡片",
        showAnswer: "看答案",
        showQuestion: "看问题",
        markAgain: "没记住",
        markKnown: "记住了",
        hintLabel: "提示",
        quoteLabel: "原文",
        backLabel: "答案",
        endTitle: "这组过完了",
        endSummary: "共 {total} 张：记住 {known}，没记住 {again}，未标记 {unseen}。",
        reviewMissed: "只再看没记住的（{count}）",
        restart: "重新开始",
        backToList: "返回卡组",
        errorMark: "标记失败：{message}",
        prev: "上一张",
        next: "下一张",
      },
      en: {
        tabTitle: "Flashcards",
        guideTitle: "Flashcards",
        guideDescription: "Turn a conversation or document into swipeable study cards and resume later.",
        refresh: "Refresh",
        loading: "Loading…",
        loadFailed: "Load failed: {message}",
        retry: "Retry",
        emptyTitle: "No decks yet",
        emptyHint: "In chat, say “turn this into 8 flashcards”; the model calls the flashcards tool to save a deck.",
        copyPrompt: "Copy generation prompt",
        copied: "Copied",
        copyFailed: "Copy failed — paste the prompt manually",
        generatePrompt:
          "Turn this conversation into 8 flashcards and save them with the flashcards tool. One recall point per card: front is a question or term, back is a 1-2 sentence answer; include a verbatim source quote when possible.",
        cardsCount: "{count} cards",
        notStarted: "Not started",
        allKnown: "All known",
        knownProgress: "Known {known}/{total}",
        againProgress: "Missed {again}",
        delete: "Delete",
        confirmDelete: "Confirm delete",
        cancel: "Cancel",
        deleting: "Deleting…",
        dialogLabel: "Flashcard player",
        close: "Close",
        progress: "Card {index} / {total}",
        shuffle: "Shuffle",
        ordered: "Ordered",
        onlyMissed: "Only missed ({count})",
        showAll: "Show all",
        noMissed: "No missed cards",
        noMissedHint: "Every card is known, or nothing has been marked yet.",
        noCards: "This deck has no cards",
        emptyDeckHint: "Generate a new deck from the conversation.",
        frontHint: "Tap the card to flip",
        backHint: "Swipe left or right to move",
        showAnswer: "Show answer",
        showQuestion: "Show question",
        markAgain: "Missed it",
        markKnown: "Got it",
        hintLabel: "Hint",
        quoteLabel: "Source",
        backLabel: "Answer",
        endTitle: "Deck finished",
        endSummary: "{total} cards: {known} known, {again} missed, {unseen} unmarked.",
        reviewMissed: "Review missed ({count})",
        restart: "Start over",
        backToList: "Back to decks",
        errorMark: "Could not save the mark: {message}",
        prev: "Previous",
        next: "Next",
      },
    };

    /** Latest bound translator; replaced when the host locale changes. */
    let translate = (key) => key;
    /** Components that re-render when the locale changes. */
    const localeListeners = new Set();

    function useT() {
      const [, force] = useState(0);
      useEffect(() => {
        const listener = () => force((value) => value + 1);
        localeListeners.add(listener);
        return () => {
          localeListeners.delete(listener);
        };
      }, []);
      return translate;
    }

    /** `t("progress", { index: 1, total: 8 })`. */
    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (whole, key) =>
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : whole,
      );
    }

    // ------------------------------------------------------------------- api

    async function readJson(path) {
      const response = await fetch(path, {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw await httpError(response);
      return response.json();
    }

    async function httpError(response) {
      let message = `HTTP ${response.status}`;
      try {
        const body = await response.json();
        message = body.message || body.error || message;
      } catch {
        // Non-JSON error body: keep the status line.
      }
      const error = new Error(message);
      error.status = response.status;
      return error;
    }

    function readState() {
      return readJson(`${BASE}/state`);
    }

    async function postAction(payload) {
      const response = await fetch(`${BASE}/action`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-dsh-flashcards-write": "1",
        },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw await httpError(response);
      return response.json();
    }

    function messageOf(error) {
      return error instanceof Error ? error.message : String(error);
    }

    /** Clipboard with a textarea fallback for a non-secure or old browser. */
    async function copyText(value) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(value);
          return true;
        }
      } catch {
        // Fall through to execCommand.
      }
      try {
        const area = document.createElement("textarea");
        area.value = value;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
      } catch {
        return false;
      }
    }

    // ---------------------------------------------------------- active deck

    /**
     * The deck the full-screen player is showing. Pure client view state: the
     * panel opens a deck, the overlay renders it, closing clears it. The Host
     * never needs to know which deck is on screen.
     */
    let activeDeck = null;
    const activeListeners = new Set();

    function subscribeActive(listener) {
      activeListeners.add(listener);
      return () => {
        activeListeners.delete(listener);
      };
    }

    function getActiveDeck() {
      return activeDeck;
    }

    function setActiveDeck(deck) {
      activeDeck = deck;
      for (const listener of activeListeners) listener();
    }

    function useActiveDeck() {
      return useSyncExternalStore(subscribeActive, getActiveDeck, () => null);
    }

    // ------------------------------------------------------------- deck util

    function cardsFor(deck, mode) {
      const cards = Array.isArray(deck?.cards) ? deck.cards : [];
      if (mode === "missed") {
        return cards.filter((card) => deck?.marks?.[card.id]?.state === "again");
      }
      return cards;
    }

    function summarizeDeck(deck) {
      let known = 0;
      let again = 0;
      let seen = 0;
      const cards = Array.isArray(deck?.cards) ? deck.cards : [];
      for (const card of cards) {
        const mark = deck?.marks?.[card.id];
        if (mark === undefined) continue;
        seen += 1;
        if (mark.state === "known") known += 1;
        else if (mark.state === "again") again += 1;
      }
      return {
        cardCount: cards.length,
        known,
        again,
        seen,
        unseen: cards.length - seen,
      };
    }

    function startIndex(cards, lastCardId) {
      if (typeof lastCardId !== "string") return 0;
      const index = cards.findIndex((card) => card.id === lastCardId);
      return index >= 0 ? index : 0;
    }

    function shuffleCards(cards) {
      const copy = [...cards];
      for (let index = copy.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(Math.random() * (index + 1));
        [copy[index], copy[swap]] = [copy[swap], copy[index]];
      }
      return copy;
    }

    // --------------------------------------------------------------- artwork

    /** The 16 px glyph for the sidebar guide and the empty state. */
    function CardsGlyph({ size = 16, className }) {
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 36 36",
          fill: "none",
          "aria-hidden": "true",
          className,
        },
        h("rect", {
          x: 6.5,
          y: 9.5,
          width: 19,
          height: 23,
          rx: 4,
          fill: "currentColor",
          opacity: 0.4,
          transform: "rotate(-7 16 21)",
        }),
        h("rect", {
          x: 11.5,
          y: 5.5,
          width: 19,
          height: 23,
          rx: 4,
          fill: "currentColor",
        }),
        h("rect", {
          x: 16.5,
          y: 12.5,
          width: 9,
          height: 2.2,
          rx: 1.1,
          fill: "var(--dsw-alias-bg-base, #fff)",
          opacity: 0.92,
        }),
        h("rect", {
          x: 16.5,
          y: 17.5,
          width: 6.5,
          height: 2.2,
          rx: 1.1,
          fill: "var(--dsw-alias-bg-base, #fff)",
          opacity: 0.68,
        }),
      );
    }

    function CloseGlyph() {
      return h(
        "svg",
        { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": "true" },
        h("path", {
          d: "M3 3 L13 13 M13 3 L3 13",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
        }),
      );
    }

    // ---------------------------------------------------------------- panel

    function DeckRow({ deck, t, deleting, busy, onOpen, onAskDelete, onDelete, onCancelDelete }) {
      const summary = summarizeDeck(deck);
      const progress =
        summary.cardCount === 0
          ? t("noCards")
          : summary.seen === 0
            ? t("notStarted")
            : summary.known === summary.cardCount
              ? t("allKnown")
              : fill(t("knownProgress"), {
                  known: summary.known,
                  total: summary.cardCount,
                });
      const again =
        summary.again > 0
          ? ` · ${fill(t("againProgress"), { again: summary.again })}`
          : "";

      return h(
        "div",
        { className: `fc-row${deleting ? " is-confirming" : ""}` },
        h(
          "button",
          {
            type: "button",
            className: "fc-row-open",
            "aria-label": `${deck.title} — ${progress}`,
            disabled: deleting,
            onClick: onOpen,
          },
          h(
            "div",
            { className: "fc-row-main" },
            h("div", { className: "fc-row-title", title: deck.title }, deck.title),
            h(
              "div",
              { className: "fc-row-meta" },
              h("span", null, fill(t("cardsCount"), { count: summary.cardCount })),
              h("span", { className: "fc-dot" }, "·"),
              h("span", { className: "fc-row-source", title: deck.source }, deck.source),
            ),
            h("div", { className: "fc-row-progress" }, `${progress}${again}`),
          ),
        ),
        deleting
          ? h(
              "div",
              { className: "fc-row-confirm" },
              h(
                "button",
                {
                  type: "button",
                  className: "fc-danger",
                  disabled: busy,
                  onClick: onDelete,
                },
                t("confirmDelete"),
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fc-ghost",
                  onClick: onCancelDelete,
                },
                t("cancel"),
              ),
            )
          : h(
              "button",
              {
                type: "button",
                className: "fc-row-delete",
                "aria-label": `${t("delete")} ${deck.title}`,
                onClick: onAskDelete,
              },
              t("delete"),
            ),
      );
    }

    function EmptyState({ t }) {
      const [notice, setNotice] = useState("");
      const [copied, setCopied] = useState(false);
      // A failed clipboard is not a dead end: the prompt itself becomes the
      // selectable fallback, so the reader can copy it by hand.
      const [showPrompt, setShowPrompt] = useState(false);

      async function copyPrompt() {
        const ok = await copyText(t("generatePrompt"));
        setCopied(ok);
        setShowPrompt(!ok);
        setNotice(ok ? "" : t("copyFailed"));
        window.setTimeout(() => {
          setCopied(false);
          setNotice("");
        }, 2200);
      }

      return h(
        "div",
        { className: "fc-empty" },
        h(CardsGlyph, { size: 30, className: "fc-empty-glyph" }),
        h("strong", { className: "fc-empty-title" }, t("emptyTitle")),
        h("p", { className: "fc-empty-hint" }, t("emptyHint")),
        h(
          "button",
          { type: "button", className: "fc-primary", onClick: () => void copyPrompt() },
          copied ? t("copied") : t("copyPrompt"),
        ),
        showPrompt
          ? h(
              "pre",
              { className: "fc-prompt", tabIndex: 0, "aria-label": t("copyPrompt") },
              t("generatePrompt"),
            )
          : null,
        notice !== "" ? h("div", { className: "fc-empty-notice" }, notice) : null,
      );
    }

    function FlashcardsPanel() {
      const t = useT();
      const [decks, setDecks] = useState([]);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState("");
      const [deletingId, setDeletingId] = useState(null);
      const [busyId, setBusyId] = useState(null);
      const [promptNotice, setPromptNotice] = useState("");
      const [promptFailed, setPromptFailed] = useState(false);

      const load = useCallback(async () => {
        try {
          const data = await readState();
          setDecks(Array.isArray(data.decks) ? data.decks : []);
          setError("");
        } catch (reason) {
          setError(messageOf(reason));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        let disposed = false;
        const tick = async () => {
          // A hidden panel does not need to re-read the store; dsh-scripts polls
          // the same way. A visible page catches up on visibilitychange.
          if (document.visibilityState === "hidden") return;
          try {
            const data = await readState();
            if (disposed) return;
            setDecks(Array.isArray(data.decks) ? data.decks : []);
            setError("");
          } catch (reason) {
            if (!disposed) setError(messageOf(reason));
          } finally {
            if (!disposed) setLoading(false);
          }
        };
        void tick();
        const timer = window.setInterval(() => void tick(), POLL_MS);
        const onVisible = () => {
          if (document.visibilityState === "visible") void tick();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
          disposed = true;
          window.clearInterval(timer);
          document.removeEventListener("visibilitychange", onVisible);
        };
      }, []);

      const sorted = useMemo(
        () =>
          [...decks].sort((left, right) => {
            const byTime = String(right.createdAt).localeCompare(String(left.createdAt));
            return byTime !== 0 ? byTime : String(right.id).localeCompare(String(left.id));
          }),
        [decks],
      );

      async function copyPrompt() {
        const ok = await copyText(t("generatePrompt"));
        setPromptFailed(!ok);
        setPromptNotice(ok ? t("copied") : t("copyFailed"));
        window.setTimeout(() => setPromptNotice(""), 2200);
      }

      async function removeDeck(id) {
        setBusyId(id);
        try {
          await postAction({ op: "deleteDeck", deckId: id });
          setDeletingId(null);
          await load();
        } catch (reason) {
          setError(messageOf(reason));
        } finally {
          setBusyId(null);
        }
      }

      const header = h(
        "header",
        { className: "fc-panel-head" },
        h(
          "div",
          { className: "fc-panel-title" },
          h("strong", null, t("tabTitle")),
          h("span", { className: "fc-count" }, String(sorted.length)),
        ),
        h(
          "div",
          { className: "fc-panel-actions" },
          sorted.length > 0
            ? h(
                "button",
                {
                  type: "button",
                  className: "fc-ghost fc-refresh",
                  onClick: () => void copyPrompt(),
                },
                t("copyPrompt"),
              )
            : null,
          h(
            "button",
            {
              type: "button",
              className: "fc-ghost fc-refresh",
              onClick: () => void load(),
              disabled: loading,
            },
            t("refresh"),
          ),
        ),
      );

      if (loading && sorted.length === 0) {
        return h(
          "div",
          { className: "fc-panel" },
          header,
          h("div", { className: "fc-center fc-muted" }, t("loading")),
        );
      }

      if (sorted.length === 0) {
        return h(
          "div",
          { className: "fc-panel" },
          header,
          error !== ""
            ? h(
                "div",
                { className: "fc-error" },
                h("span", null, fill(t("loadFailed"), { message: error })),
                h("button", { type: "button", className: "fc-ghost", onClick: () => void load() }, t("retry")),
              )
            : h(EmptyState, { t }),
        );
      }

      return h(
        "div",
        { className: "fc-panel" },
        header,
        promptNotice !== ""
          ? h("div", { className: "fc-header-notice" }, promptNotice)
          : null,
        promptFailed
          ? h(
              "pre",
              { className: "fc-prompt", tabIndex: 0, "aria-label": t("copyPrompt") },
              t("generatePrompt"),
            )
          : null,
        error !== ""
          ? h(
              "div",
              { className: "fc-error" },
              h("span", null, fill(t("loadFailed"), { message: error })),
              h("button", { type: "button", className: "fc-ghost", onClick: () => void load() }, t("retry")),
            )
          : null,
        h(
          "div",
          { className: "fc-list" },
          sorted.map((deck) =>
            h(DeckRow, {
              key: deck.id,
              deck,
              t,
              deleting: deletingId === deck.id,
              busy: busyId === deck.id,
              onOpen: () => setActiveDeck(deck),
              onAskDelete: () => setDeletingId(deck.id),
              onDelete: () => void removeDeck(deck.id),
              onCancelDelete: () => setDeletingId(null),
            }),
          ),
        ),
      );
    }

    // --------------------------------------------------------------- player

    function FlashcardsOverlay() {
      const t = useT();
      const active = useActiveDeck();
      const [deck, setDeck] = useState(null);
      const [queue, setQueue] = useState([]);
      const [index, setIndex] = useState(0);
      const [mode, setMode] = useState("all");
      const [flipped, setFlipped] = useState(false);
      const [shuffled, setShuffled] = useState(false);
      const [dx, setDx] = useState(0);
      const [error, setError] = useState("");
      const closeRef = useRef(null);
      const shellRef = useRef(null);
      const restoreRef = useRef(null);
      const drag = useRef({ x: 0, y: 0, active: false, moved: false, vertical: false });
      const dxRef = useRef(0);
      const activeId = active === null ? null : active.id;

      useEffect(() => {
        if (active === null) {
          setDeck(null);
          return;
        }
        // A deck remembered in "only missed" mode may have no missed cards left.
        // Opening it straight into an empty screen reads as broken; fall back to
        // the whole deck instead.
        const missed = cardsFor(active, "missed");
        const nextMode = active.mode === "missed" && missed.length > 0 ? "missed" : "all";
        const cards = nextMode === "missed" ? missed : cardsFor(active, "all");
        const previous = document.activeElement;
        restoreRef.current = previous instanceof HTMLElement ? previous : null;
        setDeck(active);
        setMode(nextMode);
        setQueue(cards);
        setIndex(startIndex(cards, active.lastCardId));
        setFlipped(false);
        setShuffled(false);
        setDx(0);
        dxRef.current = 0;
        setError("");
        // Only a different deck resets the player; a mark update reuses the card.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        return () => {
          // Closing a modal returns focus where the reader left it; without this
          // the caret lands on <body> and the keyboard is stranded.
          const target = restoreRef.current;
          restoreRef.current = null;
          if (target !== null && document.contains(target)) {
            window.setTimeout(() => {
              try {
                target.focus();
              } catch {
                // A detached or disabled target is fine to leave alone.
              }
            }, 0);
          }
        };
      }, [activeId]);

      const ended = index >= queue.length;
      const card = queue[index];
      const summary = deck === null ? null : summarizeDeck(deck);
      const missedCount = deck === null ? 0 : cardsFor(deck, "missed").length;

      useEffect(() => {
        if (active === null) return undefined;
        const timer = window.setTimeout(() => {
          closeRef.current?.focus?.();
        }, 0);
        return () => window.clearTimeout(timer);
      }, [activeId]);

      function close() {
        if (deck !== null) {
          void postAction({
            op: "progress",
            deckId: deck.id,
            cardId: queue[index]?.id ?? null,
            mode,
          }).catch(() => undefined);
        }
        setActiveDeck(null);
      }

      function go(delta) {
        if (deck === null || queue.length === 0) return;
        const next = Math.max(0, Math.min(queue.length, index + delta));
        if (next === index) return;
        setIndex(next);
        setFlipped(false);
        setDx(0);
        dxRef.current = 0;
        void postAction({
          op: "progress",
          deckId: deck.id,
          cardId: queue[next]?.id ?? null,
          mode,
        }).catch((reason) => setError(messageOf(reason)));
      }

      function flip() {
        if (ended) return;
        setFlipped((value) => !value);
      }

      async function mark(state) {
        if (deck === null || card === undefined || ended || !flipped) return;
        try {
          const data = await postAction({
            op: "mark",
            deckId: deck.id,
            cardId: card.id,
            state,
          });
          const updated = data.deck ?? deck;
          setDeck(updated);
          setActiveDeck(updated);
          setError("");
          if (mode === "missed") {
            // The missed queue is a live filter: a card marked known leaves it,
            // a card marked again stays at its old position. Advancing by one in
            // the stale queue showed a card the counter no longer counted.
            const nextQueue = cardsFor(updated, "missed");
            const stillThere = nextQueue.some((entry) => entry.id === card.id);
            const nextIndex = stillThere ? index + 1 : index;
            const clamped = Math.min(nextIndex, nextQueue.length);
            setQueue(nextQueue);
            setIndex(clamped);
            setFlipped(false);
            setDx(0);
            dxRef.current = 0;
            void postAction({
              op: "progress",
              deckId: updated.id,
              cardId: nextQueue[clamped]?.id ?? null,
              mode: "missed",
            }).catch(() => undefined);
          } else {
            go(1);
          }
        } catch (reason) {
          setError(fill(t("errorMark"), { message: messageOf(reason) }));
        }
      }

      function showAll() {
        if (deck === null) return;
        const cards = cardsFor(deck, "all");
        setMode("all");
        // A mode change starts a fresh ordered pass: leaving the label on
        // "ordered" while the queue stayed shuffled was a lie, and the toggle
        // would have had nothing to do on the first click.
        setShuffled(false);
        setQueue(cards);
        setIndex(0);
        setFlipped(false);
        setDx(0);
        void postAction({
          op: "progress",
          deckId: deck.id,
          cardId: null,
          mode: "all",
        }).catch(() => undefined);
      }

      function showMissed() {
        if (deck === null) return;
        const cards = cardsFor(deck, "missed");
        setMode("missed");
        setShuffled(false);
        setQueue(cards);
        setIndex(0);
        setFlipped(false);
        setDx(0);
        void postAction({
          op: "progress",
          deckId: deck.id,
          cardId: null,
          mode: "missed",
        }).catch(() => undefined);
      }

      function toggleShuffle() {
        if (deck === null) return;
        const next = !shuffled;
        const base = cardsFor(deck, mode);
        setShuffled(next);
        setQueue(next ? shuffleCards(base) : base);
        setIndex(0);
        setFlipped(false);
        setDx(0);
      }

      function restart() {
        if (deck === null) return;
        const base = cardsFor(deck, mode);
        setQueue(shuffled ? shuffleCards(base) : base);
        setIndex(0);
        setFlipped(false);
        setDx(0);
        void postAction({
          op: "progress",
          deckId: deck.id,
          cardId: null,
          mode,
        }).catch(() => undefined);
      }

      function onPointerDown(event) {
        if (ended || (typeof event.button === "number" && event.button > 0)) return;
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          active: true,
          moved: false,
          vertical: false,
        };
        setDx(0);
        dxRef.current = 0;
        try {
          if (event.pointerType === "mouse") {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }
        } catch {
          // Pointer capture is an enhancement; dragging still works without it.
        }
      }

      function onPointerMove(event) {
        if (!drag.current.active) return;
        const nextDx = event.clientX - drag.current.x;
        const nextDy = event.clientY - drag.current.y;
        if (!drag.current.moved && !drag.current.vertical) {
          if (Math.abs(nextDx) > Math.abs(nextDy) && Math.abs(nextDx) > 6) {
            drag.current.moved = true;
          } else if (Math.abs(nextDy) > Math.abs(nextDx) && Math.abs(nextDy) > 8) {
            drag.current.vertical = true;
          }
        }
        if (drag.current.moved) {
          dxRef.current = nextDx;
          setDx(nextDx);
        }
      }

      function onPointerUp() {
        if (!drag.current.active) return;
        const moved = drag.current.moved;
        const vertical = drag.current.vertical;
        const distance = dxRef.current;
        drag.current.active = false;
        setDx(0);
        dxRef.current = 0;
        if (!moved && !vertical) {
          flip();
          return;
        }
        if (moved) {
          if (distance > SWIPE_THRESHOLD) go(1);
          else if (distance < -SWIPE_THRESHOLD) go(-1);
        }
      }

      function onPointerCancel() {
        drag.current.active = false;
        setDx(0);
        dxRef.current = 0;
      }

      useEffect(() => {
        if (active === null) return undefined;
        const onKey = (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            close();
            return;
          }
          // The overlay is modal, so Tab stays inside it. Without this, tabbing
          // walked into the conversation behind an opaque full-screen player.
          if (event.key === "Tab" && shellRef.current !== null) {
            const focusables = Array.from(
              shellRef.current.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
              ),
            );
            if (focusables.length > 0) {
              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
                return;
              }
              if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
                return;
              }
            }
          }
          // A focused control owns its own keys. Without this, Enter on "Got it"
          // flipped the card instead of pressing the button, and Space on the
          // close button did the same — pointer and touch paths still looked fine.
          const control =
            event.target instanceof Element
              ? event.target.closest(
                  'button, a, [role="button"], input, textarea, select, [contenteditable="true"]',
                )
              : null;
          if (control !== null) return;
          const tag = event.target?.tagName;
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) {
            return;
          }
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            go(-1);
          } else if (event.key === "ArrowRight") {
            event.preventDefault();
            go(1);
          } else if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            flip();
          } else if (event.key === "1") {
            event.preventDefault();
            void mark("again");
          } else if (event.key === "2") {
            event.preventDefault();
            void mark("known");
          }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      });

      if (active === null || deck === null || summary === null) return null;

      const onBackdrop = (event) => {
        if (event.target === event.currentTarget) close();
      };

      const progressText = fill(t("progress"), {
        index: Math.min(index + 1, queue.length),
        total: queue.length,
      });
      const progressRatio =
        queue.length === 0 ? 0 : Math.min(index + 1, queue.length) / queue.length;

      const top = h(
        "header",
        { className: "fc-top" },
        h(
          "button",
          {
            ref: closeRef,
            type: "button",
            className: "fc-icon",
            onClick: close,
            title: t("close"),
            "aria-label": t("close"),
          },
          h(CloseGlyph),
        ),
        h(
          "div",
          { className: "fc-top-main" },
          h("strong", { className: "fc-top-title", title: deck.title }, deck.title),
          h("span", { className: "fc-top-source", title: deck.source }, deck.source),
        ),
        h(
          "div",
          { className: "fc-top-actions" },
          queue.length > 0
            ? h("span", { className: "fc-top-progress" }, progressText)
            : null,
          h(
            "button",
            { type: "button", className: "fc-ghost", onClick: toggleShuffle },
            shuffled ? t("ordered") : t("shuffle"),
          ),
          h(
            "button",
            {
              type: "button",
              className: "fc-ghost",
              onClick: mode === "missed" ? showAll : showMissed,
              disabled: mode === "all" && missedCount === 0,
              title: mode === "all" && missedCount === 0 ? t("noMissed") : undefined,
            },
            mode === "missed"
              ? t("showAll")
              : fill(t("onlyMissed"), { count: missedCount }),
          ),
        ),
      );

      const bar = h(
        "div",
        { className: "fc-progressbar" },
        h("div", { style: { width: `${Math.round(progressRatio * 100)}%` } }),
      );

      let body;
      if (queue.length === 0) {
        body = h(
          "div",
          { className: "fc-end" },
          h("h2", null, mode === "missed" ? t("noMissed") : t("noCards")),
          h("p", { className: "fc-muted" }, mode === "missed" ? t("noMissedHint") : t("emptyDeckHint")),
          h(
            "div",
            { className: "fc-end-actions" },
            mode === "missed"
              ? h("button", { type: "button", className: "fc-primary", onClick: showAll }, t("showAll"))
              : null,
            h("button", { type: "button", className: "fc-ghost", onClick: close }, t("backToList")),
          ),
        );
      } else if (ended) {
        body = h(
          "div",
          { className: "fc-end" },
          h("h2", null, t("endTitle")),
          h(
            "p",
            { className: "fc-muted" },
            fill(t("endSummary"), {
              total: summary.cardCount,
              known: summary.known,
              again: summary.again,
              unseen: summary.unseen,
            }),
          ),
          h(
            "div",
            { className: "fc-end-actions" },
            h(
              "button",
              {
                type: "button",
                className: "fc-primary",
                onClick: showMissed,
                disabled: missedCount === 0,
              },
              fill(t("reviewMissed"), { count: missedCount }),
            ),
            h("button", { type: "button", className: "fc-ghost", onClick: restart }, t("restart")),
            h("button", { type: "button", className: "fc-ghost", onClick: close }, t("backToList")),
          ),
        );
      } else {
        body = h(
          "div",
          { className: "fc-play" },
          h(
            "div",
            { className: "fc-stage" },
            h(
              "div",
              {
                className: "fc-card-wrap",
                style: {
                  transform: `translateX(${dx}px)`,
                  transition: dx === 0 ? "transform 160ms ease" : "none",
                },
              },
              h(
                "div",
                {
                  className: `fc-card${flipped ? " is-flipped" : ""}`,
                  role: "group",
                  tabIndex: 0,
                  "aria-live": "polite",
                  onPointerDown,
                  onPointerMove,
                  onPointerUp,
                  onPointerCancel,
                },
                h(
                  "div",
                  { className: "fc-card-inner" },
                  h(
                    "div",
                    { className: "fc-face fc-front", "aria-hidden": flipped },
                    h("div", { className: "fc-front-text" }, card.front),
                    card.hint !== ""
                      ? h(
                          "div",
                          { className: "fc-hint" },
                          h("span", { className: "fc-hint-label" }, t("hintLabel")),
                          card.hint,
                        )
                      : null,
                    h("div", { className: "fc-flip-hint" }, t("frontHint")),
                  ),
                  h(
                    "div",
                    { className: "fc-face fc-back", "aria-hidden": !flipped },
                    h("div", { className: "fc-back-label" }, t("backLabel")),
                    h("div", { className: "fc-back-text" }, card.back),
                    card.quote !== ""
                      ? h(
                          "blockquote",
                          { className: "fc-quote" },
                          h("span", { className: "fc-quote-label" }, t("quoteLabel")),
                          card.quote,
                        )
                      : null,
                    h("div", { className: "fc-flip-hint" }, t("backHint")),
                  ),
                ),
              ),
            ),
          ),
          h(
            "div",
            { className: "fc-controls" },
            h(
              "button",
              {
                type: "button",
                className: "fc-ghost",
                onClick: () => go(-1),
                disabled: index === 0,
              },
              t("prev"),
            ),
            h(
              "button",
              { type: "button", className: "fc-primary", onClick: flip },
              flipped ? t("showQuestion") : t("showAnswer"),
            ),
            h(
              "button",
              {
                type: "button",
                className: "fc-ghost",
                onClick: () => go(1),
                disabled: index >= queue.length - 1,
              },
              t("next"),
            ),
          ),
          flipped
            ? h(
                "div",
                { className: "fc-marks" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fc-mark fc-mark-again",
                    onClick: () => void mark("again"),
                  },
                  t("markAgain"),
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fc-mark fc-mark-known",
                    onClick: () => void mark("known"),
                  },
                  t("markKnown"),
                ),
              )
            : null,
        );
      }

      const overlay = h(
        "div",
        {
          className: "fc-overlay",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": t("dialogLabel"),
          onClick: onBackdrop,
        },
        h(
          "div",
          { className: "fc-shell", ref: shellRef },
          top,
          bar,
          body,
          error !== "" ? h("div", { className: "fc-error-bar", role: "alert" }, error) : null,
        ),
      );
      // Portalled so a fullscreen or floating right sidebar (z-index 40/60) cannot
      // cover the player; `shell.overlay` itself lives inside the frame's own
      // stacking context. The fallback keeps the plugin usable without ReactDOM.
      return createPortal === null ? overlay : createPortal(overlay, document.body);
    }

    // ------------------------------------------------------------------ css

    const CSS = `
      .fc-panel {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--dsw-alias-label-primary, currentColor);
        font-size: var(--dsh-content-font-size, 13px);
      }
      .fc-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 2px 6px;
        flex: none;
      }
      .fc-panel-title {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      .fc-panel-title strong {
        font-size: 13px;
        font-weight: 600;
      }
      .fc-panel-actions {
        flex: none;
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .fc-panel-actions .fc-ghost {
        font-size: 11px;
        padding: 2px 6px;
      }
      .fc-count {
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 9px;
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.12));
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
        font-size: 10px;
        line-height: 18px;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .fc-ghost, .fc-primary, .fc-danger, .fc-row-delete {
        border: 1px solid transparent;
        border-radius: 8px;
        background: transparent;
        color: var(--dsw-alias-label-secondary, currentColor);
        font: inherit;
        cursor: pointer;
        padding: 4px 8px;
      }
      .fc-ghost:hover, .fc-row-delete:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.1));
        color: var(--dsw-alias-label-primary, currentColor);
      }
      .fc-primary {
        background: var(--dsw-alias-button-primary-fill, #4d6bfe);
        color: var(--dsw-alias-label-primary-foreground, #fff);
        padding: 6px 12px;
      }
      .fc-primary:hover {
        filter: brightness(1.04);
      }
      .fc-primary:disabled, .fc-ghost:disabled, .fc-danger:disabled {
        opacity: .45;
        cursor: default;
      }
      .fc-danger {
        color: var(--dsw-alias-state-error-primary, #c43d3d);
        border-color: var(--dsw-alias-border-l1, rgba(127,127,127,.2));
      }
      .fc-refresh {
        font-size: 11px;
        padding: 2px 6px;
      }
      .fc-list {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 0 2px 10px;
      }
      .fc-list::-webkit-scrollbar-thumb {
        background: var(--dsw-alias-scrollbar-bg-l2, rgba(127,127,127,.2));
        border-radius: 4px;
      }
      .fc-row {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 4px 6px 6px;
        border-radius: 9px;
      }
      .fc-row:hover, .fc-row:focus-within {
        background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08));
      }
      .fc-row.is-confirming {
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.08));
      }
      .fc-row-open {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        text-align: left;
        background: transparent;
        border: 0;
        border-radius: 6px;
        padding: 3px 2px;
        color: inherit;
        font: inherit;
        cursor: pointer;
        outline: none;
      }
      .fc-row-open:focus-visible {
        box-shadow: inset 0 0 0 1px var(--dsw-alias-accent, #4d6bfe);
      }
      .fc-row-open:disabled {
        cursor: default;
        opacity: .75;
      }
      .fc-row-main {
        width: 100%;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .fc-row-title {
        font-size: 13px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .fc-row-meta {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        font-size: 11px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
      }
      .fc-row-source {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      .fc-dot {
        opacity: .5;
      }
      .fc-row-progress {
        font-size: 11px;
        color: var(--dsw-alias-label-secondary, rgba(127,127,127,.95));
      }
      .fc-row-delete {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 24px;
        min-height: 24px;
        font-size: 11px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
        padding: 2px 6px;
      }
      .fc-row-confirm {
        flex: none;
        display: flex;
        align-items: center;
        gap: 2px;
      }
      .fc-row-confirm .fc-danger,
      .fc-row-confirm .fc-ghost {
        min-height: 24px;
        font-size: 11px;
        padding: 2px 6px;
      }
      .fc-center {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 24px;
      }
      .fc-muted {
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
      }
      .fc-empty {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 24px 14px;
        text-align: center;
      }
      .fc-empty-glyph {
        color: var(--dsw-alias-accent, #4d6bfe);
        opacity: .85;
        margin-bottom: 2px;
      }
      .fc-empty-title {
        font-size: 13px;
        font-weight: 600;
      }
      .fc-empty-hint {
        margin: 0;
        max-width: 280px;
        font-size: 11px;
        line-height: 1.6;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
      }
      .fc-empty-notice {
        font-size: 10px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
      }
      .fc-header-notice {
        flex: none;
        padding: 0 2px 4px;
        font-size: 10px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
      }
      .fc-prompt {
        flex: none;
        width: 100%;
        max-height: 150px;
        overflow: auto;
        margin: 0 0 4px;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.08));
        color: var(--dsw-alias-label-secondary, rgba(127,127,127,.95));
        font-family: var(--dsh-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
        font-size: 11px;
        line-height: 1.55;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        text-align: left;
        user-select: text;
      }
      .fc-error {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c43d3d) 10%, transparent);
        color: var(--dsw-alias-state-error-primary, #c43d3d);
        font-size: 11px;
      }
      .fc-error span {
        flex: 1;
        min-width: 0;
      }

      .fc-overlay {
        position: fixed;
        inset: 0;
        z-index: 500;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: var(--dsw-alias-bg-base, #fff);
        color: var(--dsw-alias-label-primary, currentColor);
        font-size: var(--dsh-content-font-size, 13px);
      }
      .fc-shell {
        width: min(720px, 100%);
        height: min(760px, 92vh);
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-height: 0;
      }
      .fc-top {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: none;
        min-width: 0;
      }
      .fc-icon {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--dsw-alias-label-secondary, currentColor);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .fc-icon:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.1));
        color: var(--dsw-alias-label-primary, currentColor);
      }
      .fc-top-main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .fc-top-title {
        font-size: 14px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .fc-top-source {
        font-size: 11px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .fc-top-actions {
        flex: none;
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }
      .fc-top-progress {
        font-size: 11px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.85));
        font-variant-numeric: tabular-nums;
        padding: 0 4px;
      }
      .fc-top-actions .fc-ghost {
        font-size: 11px;
        padding: 3px 7px;
      }
      .fc-progressbar {
        flex: none;
        height: 3px;
        border-radius: 2px;
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.14));
        overflow: hidden;
      }
      .fc-progressbar > div {
        height: 100%;
        border-radius: 2px;
        background: var(--dsw-alias-accent, #4d6bfe);
        transition: width 180ms ease;
      }
      .fc-play {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .fc-stage {
        flex: 1;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .fc-card-wrap {
        width: min(560px, 92vw);
        height: min(420px, 56vh);
      }
      .fc-card {
        position: relative;
        width: 100%;
        height: 100%;
        transform-style: preserve-3d;
        transition: transform 380ms cubic-bezier(.2, .7, .2, 1);
        cursor: grab;
        touch-action: pan-y;
        user-select: none;
        outline: none;
      }
      .fc-card:active {
        cursor: grabbing;
      }
      .fc-card:focus-visible .fc-face {
        box-shadow: var(--dsw-elevation-panel, 0 1px 2px rgba(0,0,0,.06)), 0 0 0 2px var(--dsw-alias-accent, #4d6bfe);
      }
      .fc-card.is-flipped {
        transform: rotateY(180deg);
      }
      .fc-card-inner {
        position: relative;
        width: 100%;
        height: 100%;
      }
      .fc-face {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 28px 28px 38px;
        border-radius: 20px;
        border: 0;
        /* bg-layer-1 and bg-base are both #fff in the light palette, which left
           the card with a 1px 4%-black border as its only edge; the dedicated
           card fill plus the panel elevation token keeps it a card in both
           themes. */
        background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, #f7f7f8));
        box-shadow: var(--dsw-elevation-panel, 0 1px 2px rgba(0,0,0,.06), 0 8px 24px rgba(0,0,0,.06));
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
        overflow: auto;
      }
      .fc-front {
        align-items: center;
        /* Centering a flex column that can overflow clips the first line once
           the content is taller than the card; auto margins center it instead. */
        justify-content: flex-start;
        text-align: center;
      }
      .fc-back {
        transform: rotateY(180deg);
        justify-content: flex-start;
      }
      .fc-front-text {
        margin: auto 0;
        font-size: clamp(20px, 3.6vw, 30px);
        line-height: 1.45;
        font-weight: 600;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .fc-back-label {
        font-size: 10px;
        letter-spacing: .08em;
        text-transform: uppercase;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
      }
      .fc-back-text {
        font-size: 16px;
        line-height: 1.65;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .fc-hint {
        max-width: 100%;
        padding: 6px 10px;
        border-radius: 8px;
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.1));
        color: var(--dsw-alias-label-secondary, rgba(127,127,127,.95));
        font-size: 12px;
        line-height: 1.5;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .fc-hint-label {
        margin-right: 6px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: .06em;
      }
      .fc-quote {
        margin: 0;
        padding: 8px 12px;
        border-left: 3px solid var(--dsw-alias-accent, #4d6bfe);
        border-radius: 0 8px 8px 0;
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.07));
        color: var(--dsw-alias-label-secondary, rgba(127,127,127,.95));
        font-size: 12px;
        line-height: 1.6;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .fc-quote-label {
        display: block;
        margin-bottom: 2px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: .06em;
      }
      .fc-flip-hint {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 14px;
        text-align: center;
        font-size: 11px;
        color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8));
        pointer-events: none;
      }
      .fc-controls {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }
      .fc-controls .fc-ghost,
      .fc-controls .fc-primary {
        min-width: 84px;
        text-align: center;
      }
      .fc-marks {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      .fc-mark {
        min-width: 132px;
        padding: 9px 18px;
        border-radius: 10px;
        border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.22));
        background: var(--dsw-alias-fill-l1, rgba(127,127,127,.08));
        color: var(--dsw-alias-label-primary, currentColor);
        font: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      .fc-mark-again {
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c43d3d) 8%, transparent);
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c43d3d) 38%, var(--dsw-alias-border-l1, rgba(127,127,127,.22)));
      }
      .fc-mark-known {
        background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #2f9e5e) 8%, transparent);
        border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #2f9e5e) 38%, var(--dsw-alias-border-l1, rgba(127,127,127,.22)));
      }
      .fc-mark:hover {
        filter: brightness(1.03);
      }
      .fc-end {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        text-align: center;
        padding: 24px;
      }
      .fc-end h2 {
        margin: 0;
        font-size: 20px;
        font-weight: 600;
      }
      .fc-end p {
        margin: 0;
        max-width: 460px;
        line-height: 1.65;
      }
      .fc-end-actions {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 4px;
      }
      .fc-error-bar {
        flex: none;
        padding: 6px 10px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c43d3d) 10%, transparent);
        color: var(--dsw-alias-state-error-primary, #c43d3d);
        font-size: 11px;
        text-align: center;
      }
      @media (max-width: 640px) {
        .fc-overlay {
          padding: 12px;
        }
        .fc-shell {
          height: 100%;
          width: 100%;
          gap: 8px;
        }
        .fc-top {
          align-items: flex-start;
        }
        .fc-top-actions {
          gap: 2px;
        }
        .fc-top-actions .fc-ghost {
          font-size: 10px;
          padding: 2px 5px;
        }
        .fc-top-progress {
          font-size: 10px;
        }
        .fc-card-wrap {
          width: 100%;
          height: min(420px, 58vh);
        }
        .fc-face {
          padding: 20px 18px 34px;
          border-radius: 16px;
        }
        .fc-front-text {
          font-size: clamp(19px, 5.4vw, 26px);
        }
        .fc-back-text {
          font-size: 15px;
        }
        .fc-mark {
          min-width: 112px;
          padding: 8px 14px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .fc-card, .fc-progressbar > div {
          transition: none !important;
        }
      }
    `;

    // ---------------------------------------------------------------- plugin

    return {
      // Headless seam for the pure queue helpers; the panel and player are
      // exercised through the live UI, not here.
      __internals: { cardsFor, summarizeDeck, startIndex, shuffleCards },
      inject: ["slots", "sidebarRightTabs", "locale"],
      apply(ctx) {
        ctx.effect(() => {
          const tag = document.createElement("style");
          tag.dataset.dshFlashcards = "";
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => tag.remove();
        }, "dsh-flashcards: styles");

        ctx.effect(() => ctx.locale.register(NS, DICTS), "dsh-flashcards: dictionaries");

        ctx.effect(() => {
          translate = ctx.locale.bind(NS);
          const off = ctx.locale.subscribe(() => {
            for (const listener of localeListeners) listener();
          });
          return () => {
            off();
            translate = (key) => key;
          };
        }, "dsh-flashcards: locale binding");

        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id: TAB_ID,
              kind: TAB_KIND,
              title: () => translate("tabTitle"),
              guide: [
                {
                  id: "dsh-flashcards-panel",
                  order: 66,
                  title: () => translate("guideTitle"),
                  description: () => translate("guideDescription"),
                  icon: CardsGlyph,
                },
              ],
            }),
          "dsh-flashcards: tab type",
        );

        ctx.effect(
          () =>
            ctx.slots.inject("sidebar.right.pane.tab", () =>
              ctx.slots.register(
                { name: "sidebar.right.pane.tab", key: TAB_ID },
                FlashcardsPanel,
              ),
            ),
          "dsh-flashcards: panel slot",
        );

        ctx.effect(
          () =>
            ctx.slots.inject("shell.overlay", () =>
              ctx.slots.register(
                { name: "shell.overlay", id: OVERLAY_ID },
                FlashcardsOverlay,
              ),
            ),
          "dsh-flashcards: player slot",
        );
      },
    };
  },
});
