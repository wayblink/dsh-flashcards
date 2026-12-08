/**
 * Pure deck/card/mark model for dsh-flashcards.
 *
 * The same three objects a civil deck has: a deck (source + config + version),
 * cards (front/back/hint/quote), and per-card marks (known/again + seen count).
 * The store file is only a serialization detail; when this incubation moves into
 * civil these functions map one-to-one onto deck/card/mark tables.
 *
 * @module dsh-flashcards/model
 */

import { randomUUID } from 'node:crypto'

export const VERSION = 1
export const MAX_CARDS = 30
export const LIMITS = {
  title: 120,
  source: 200,
  front: 200,
  back: 600,
  hint: 300,
  quote: 300,
}

/** An error carrying a stable code the HTTP layer maps to a status. */
export function fail(code, message) {
  return Object.assign(new Error(message), { code })
}

/** Trim, normalize newlines, and keep the empty string for "not provided". */
function text(value) {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : ''
}

/** Single-line text for titles, sources, and dedupe keys. */
function line(value) {
  return text(value).replace(/\s*\n+\s*/g, ' ')
}

export function emptyState() {
  return { version: VERSION, decks: [] }
}

/** Normalize whatever is on disk into the current shape, dropping unreadable bits. */
export function normalizeState(raw) {
  const state = emptyState()
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.decks)) return state
  const seenDecks = new Set()
  for (const value of raw.decks) {
    const deck = normalizeDeck(value)
    if (deck === undefined || seenDecks.has(deck.id)) continue
    seenDecks.add(deck.id)
    state.decks.push(deck)
  }
  return state
}

function normalizeDeck(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const id = text(raw.id)
  if (id === '') return undefined
  const cards = []
  const seenCards = new Set()
  const seenFronts = new Set()
  if (Array.isArray(raw.cards)) {
    for (const value of raw.cards) {
      const card = normalizeCard(value)
      if (card === undefined || seenCards.has(card.id)) continue
      const key = dedupeKey(card.front)
      if (seenFronts.has(key)) continue
      seenCards.add(card.id)
      seenFronts.add(key)
      cards.push(card)
      if (cards.length >= MAX_CARDS) break
    }
  }
  if (cards.length === 0) return undefined
  const marks = {}
  if (raw.marks !== null && typeof raw.marks === 'object' && !Array.isArray(raw.marks)) {
    for (const card of cards) {
      const mark = raw.marks[card.id]
      if (mark === null || typeof mark !== 'object') continue
      const state = mark.state === 'known' || mark.state === 'again' ? mark.state : null
      if (state === null) continue
      marks[card.id] = {
        state,
        seenCount:
          Number.isFinite(mark.seenCount) && mark.seenCount > 0
            ? Math.floor(mark.seenCount)
            : 1,
        lastSeenAt: text(mark.lastSeenAt) || undefined,
      }
    }
  }
  const createdAt = text(raw.createdAt) || new Date().toISOString()
  return {
    id,
    title: line(raw.title).slice(0, LIMITS.title) || '闪卡',
    source: line(raw.source).slice(0, LIMITS.source) || '当前对话',
    cards,
    marks,
    lastCardId: cards.some((card) => card.id === raw.lastCardId) ? raw.lastCardId : null,
    mode: raw.mode === 'missed' ? 'missed' : 'all',
    createdAt,
    updatedAt: text(raw.updatedAt) || createdAt,
  }
}

function normalizeCard(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const id = text(raw.id)
  const front = text(raw.front)
  const back = text(raw.back)
  if (id === '' || front === '' || back === '') return undefined
  if (front.length > LIMITS.front || back.length > LIMITS.back) return undefined
  return {
    id,
    front,
    back,
    hint: text(raw.hint).slice(0, LIMITS.hint),
    quote: text(raw.quote).slice(0, LIMITS.quote),
  }
}

/** What "the same front" means: NFKC + case-fold + collapsed whitespace. */
export function dedupeKey(value) {
  return text(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * Validate cards the model wrote. IDs are assigned here, not trusted from input.
 *
 * The rules are deliberately structural: one concise recall point per card, no
 * duplicate fronts, no essay-sized back. Content quality is the model's job; a
 * quote is encouraged but not verified against the conversation here.
 */
export function validateCards(rawCards) {
  if (!Array.isArray(rawCards)) {
    throw fail('invalid_cards', 'cards must be an array')
  }
  if (rawCards.length === 0) {
    throw fail('invalid_cards', 'cards must contain at least one card')
  }
  if (rawCards.length > MAX_CARDS) {
    throw fail('invalid_cards', `cards must contain at most ${MAX_CARDS} cards`)
  }
  const cards = []
  const seen = new Set()
  rawCards.forEach((raw, index) => {
    const front = text(raw?.front)
    const back = text(raw?.back)
    const hint = text(raw?.hint)
    const quote = text(raw?.quote)
    if (front === '') throw fail('invalid_cards', `card ${index + 1} has no front`)
    if (back === '') throw fail('invalid_cards', `card ${index + 1} has no back`)
    if (front.length > LIMITS.front) {
      throw fail('invalid_cards', `card ${index + 1} front is longer than ${LIMITS.front} characters`)
    }
    if (back.length > LIMITS.back) {
      throw fail('invalid_cards', `card ${index + 1} back is longer than ${LIMITS.back} characters`)
    }
    if (hint.length > LIMITS.hint) {
      throw fail('invalid_cards', `card ${index + 1} hint is longer than ${LIMITS.hint} characters`)
    }
    if (quote.length > LIMITS.quote) {
      throw fail('invalid_cards', `card ${index + 1} quote is longer than ${LIMITS.quote} characters`)
    }
    const key = dedupeKey(front)
    if (seen.has(key)) {
      throw fail('invalid_cards', `card ${index + 1} repeats an earlier front`)
    }
    seen.add(key)
    cards.push({ id: `c${index + 1}`, front, back, hint, quote })
  })
  return cards
}

export function createDeck(state, input, options = {}) {
  const title = line(input?.title).slice(0, LIMITS.title) || '对话 · 闪卡'
  const source = line(input?.source).slice(0, LIMITS.source) || '当前对话'
  const cards = validateCards(input?.cards)
  const now = options.now || new Date().toISOString()
  const deck = {
    id: options.id || randomUUID(),
    title,
    source,
    cards,
    marks: {},
    lastCardId: null,
    mode: 'all',
    createdAt: now,
    updatedAt: now,
  }
  state.decks.unshift(deck)
  return deck
}

export function findDeck(state, deckId) {
  return state.decks.find((deck) => deck.id === deckId)
}

export function requireDeck(state, deckId) {
  const deck = findDeck(state, deckId)
  if (deck === undefined) throw fail('not_found', 'deck not found')
  return deck
}

export function requireCard(deck, cardId) {
  const card = deck.cards.find((entry) => entry.id === cardId)
  if (card === undefined) throw fail('not_found', 'card not found')
  return card
}

export function markCard(state, deckId, cardId, mark, now = new Date().toISOString()) {
  const deck = requireDeck(state, deckId)
  requireCard(deck, cardId)
  if (mark !== 'known' && mark !== 'again') {
    throw fail('invalid_payload', 'mark must be known or again')
  }
  const previous = deck.marks[cardId]
  deck.marks[cardId] = {
    state: mark,
    seenCount: (previous?.seenCount || 0) + 1,
    lastSeenAt: now,
  }
  deck.updatedAt = now
  return deck
}

export function setProgress(state, deckId, { cardId = null, mode = null } = {}, now = new Date().toISOString()) {
  const deck = requireDeck(state, deckId)
  if (mode === 'all' || mode === 'missed') deck.mode = mode
  if (cardId === null || cardId === undefined) {
    deck.lastCardId = null
  } else {
    requireCard(deck, cardId)
    deck.lastCardId = cardId
  }
  deck.updatedAt = now
  return deck
}

export function updateCard(state, deckId, cardId, patch, now = new Date().toISOString()) {
  const deck = requireDeck(state, deckId)
  const card = requireCard(deck, cardId)
  const front = patch?.front === undefined ? card.front : text(patch.front)
  const back = patch?.back === undefined ? card.back : text(patch.back)
  if (front === '' || back === '') throw fail('invalid_cards', 'front and back cannot be empty')
  if (front.length > LIMITS.front || back.length > LIMITS.back) {
    throw fail('invalid_cards', 'card is too long')
  }
  const key = dedupeKey(front)
  if (deck.cards.some((entry) => entry.id !== cardId && dedupeKey(entry.front) === key)) {
    throw fail('invalid_cards', 'front repeats another card')
  }
  card.front = front
  card.back = back
  if (patch?.hint !== undefined) card.hint = text(patch.hint).slice(0, LIMITS.hint)
  if (patch?.quote !== undefined) card.quote = text(patch.quote).slice(0, LIMITS.quote)
  deck.updatedAt = now
  return deck
}

export function deleteCard(state, deckId, cardId, now = new Date().toISOString()) {
  const deck = requireDeck(state, deckId)
  requireCard(deck, cardId)
  deck.cards = deck.cards.filter((entry) => entry.id !== cardId)
  delete deck.marks[cardId]
  if (deck.lastCardId === cardId) deck.lastCardId = null
  deck.updatedAt = now
  return deck
}

export function deleteDeck(state, deckId) {
  const index = state.decks.findIndex((deck) => deck.id === deckId)
  if (index < 0) throw fail('not_found', 'deck not found')
  state.decks.splice(index, 1)
}

export function summary(deck) {
  let known = 0
  let again = 0
  let seen = 0
  for (const card of deck.cards) {
    const mark = deck.marks[card.id]
    if (mark === undefined) continue
    seen += 1
    if (mark.state === 'known') known += 1
    else if (mark.state === 'again') again += 1
  }
  return {
    id: deck.id,
    title: deck.title,
    source: deck.source,
    cardCount: deck.cards.length,
    known,
    again,
    seen,
    unseen: deck.cards.length - seen,
    lastCardId: deck.lastCardId,
    mode: deck.mode,
    createdAt: deck.createdAt,
    updatedAt: deck.updatedAt,
  }
}

export function listDecks(state) {
  return [...state.decks]
    .sort((left, right) => {
      const byTime = String(right.createdAt).localeCompare(String(left.createdAt))
      return byTime !== 0 ? byTime : String(right.id).localeCompare(String(left.id))
    })
    .map(summary)
}
