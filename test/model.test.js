import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createDeck,
  deleteCard,
  deleteDeck,
  emptyState,
  listDecks,
  markCard,
  normalizeState,
  setProgress,
  validateCards,
} from '../lib/model.js'

test('createDeck assigns stable card ids and defaults', () => {
  const state = emptyState()
  const deck = createDeck(
    state,
    {
      cards: [
        { front: '缩放点积注意力里为什么要除以 √d_k？', back: '把点积方差拉回 1，避免 softmax 饱和。', quote: '除以 √d_k' },
        { front: 'FSRS 是什么？', back: '一种间隔重复排程算法。' },
      ],
    },
    { id: 'deck-1', now: '2026-01-01T00:00:00.000Z' },
  )

  assert.equal(deck.id, 'deck-1')
  assert.equal(deck.title, '对话 · 闪卡')
  assert.equal(deck.source, '当前对话')
  assert.equal(deck.cards.length, 2)
  assert.deepEqual(deck.cards.map((card) => card.id), ['c1', 'c2'])
  assert.equal(deck.createdAt, '2026-01-01T00:00:00.000Z')
  assert.deepEqual(state.decks.map((entry) => entry.id), ['deck-1'])
})

test('duplicate fronts and oversized cards are rejected', () => {
  assert.throws(
    () =>
      validateCards([
        { front: '什么是 RAG', back: '检索增强生成。' },
        { front: '什么是  RAG ', back: '重复。' },
      ]),
    /repeats an earlier front/,
  )

  assert.throws(
    () => validateCards([{ front: 'x'.repeat(201), back: 'y' }]),
    /front is longer/,
  )

  assert.throws(() => validateCards([]), /at least one card/)
})

test('marks, progress, and list summaries', () => {
  const state = emptyState()
  const deck = createDeck(
    state,
    { title: 'T', cards: [{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }] },
    { id: 'deck-1', now: '2026-01-01T00:00:00.000Z' },
  )

  markCard(state, deck.id, 'c1', 'known', '2026-01-01T00:01:00.000Z')
  markCard(state, deck.id, 'c2', 'again', '2026-01-01T00:02:00.000Z')
  markCard(state, deck.id, 'c2', 'known', '2026-01-01T00:03:00.000Z')

  assert.deepEqual(deck.marks.c1, {
    state: 'known',
    seenCount: 1,
    lastSeenAt: '2026-01-01T00:01:00.000Z',
  })
  assert.equal(deck.marks.c2.seenCount, 2)
  assert.equal(deck.marks.c2.state, 'known')

  setProgress(state, deck.id, { cardId: 'c2', mode: 'missed' }, '2026-01-01T00:04:00.000Z')
  assert.equal(deck.lastCardId, 'c2')
  assert.equal(deck.mode, 'missed')

  const [summary] = listDecks(state)
  assert.equal(summary.cardCount, 2)
  assert.equal(summary.known, 2)
  assert.equal(summary.again, 0)
  assert.equal(summary.seen, 2)
})

test('deleteCard and deleteDeck remove related marks', () => {
  const state = emptyState()
  const deck = createDeck(
    state,
    { cards: [{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }] },
    { id: 'deck-1', now: '2026-01-01T00:00:00.000Z' },
  )
  markCard(state, deck.id, 'c1', 'known')
  deleteCard(state, deck.id, 'c1')
  assert.equal(deck.cards.length, 1)
  assert.equal(deck.marks.c1, undefined)

  deleteDeck(state, 'deck-1')
  assert.equal(state.decks.length, 0)
  assert.throws(() => deleteDeck(state, 'deck-1'), /deck not found/)
})

test('normalizeState drops corrupt decks, duplicate cards, and orphan marks', () => {
  const state = normalizeState({
    version: 1,
    decks: [
      {
        id: 'ok',
        title: 'T',
        source: 'S',
        cards: [
          { id: 'c1', front: 'a', back: 'b' },
          { id: 'c2', front: 'a', back: 'duplicate front' },
          { id: 'c3', front: 'c', back: 'd' },
        ],
        marks: {
          c1: { state: 'known', seenCount: 3, lastSeenAt: 'now' },
          c3: { state: 'bogus' },
          c9: { state: 'known' },
        },
        lastCardId: 'c9',
        mode: 'missed',
      },
      { id: 'empty', cards: [] },
      { title: 'no id', cards: [{ id: 'c1', front: 'a', back: 'b' }] },
    ],
  })

  assert.equal(state.decks.length, 1)
  const [deck] = state.decks
  assert.deepEqual(deck.cards.map((card) => card.id), ['c1', 'c3'])
  assert.equal(deck.marks.c1.seenCount, 3)
  assert.equal(deck.marks.c3, undefined)
  assert.equal(deck.marks.c9, undefined)
  assert.equal(deck.lastCardId, null)
  assert.equal(deck.mode, 'missed')
})

test('listDecks returns newest first', () => {
  const state = emptyState()
  createDeck(state, { title: 'old', cards: [{ front: 'a', back: 'b' }] }, {
    id: 'old',
    now: '2026-01-01T00:00:00.000Z',
  })
  createDeck(state, { title: 'new', cards: [{ front: 'c', back: 'd' }] }, {
    id: 'new',
    now: '2026-01-02T00:00:00.000Z',
  })

  assert.deepEqual(
    listDecks(state).map((deck) => deck.id),
    ['new', 'old'],
  )
})
