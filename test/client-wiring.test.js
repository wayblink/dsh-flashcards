/**
 * The browser half is a plain module-table plugin, so its wiring can be checked
 * without a browser: load the module with a stub loader, call the factory, then
 * apply it to a stub context and assert what it registered. Rendering itself is
 * not covered here — that needs the live page.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

function stubReact() {
  const createElement = (type, props, ...children) => ({ type, props, children })
  return {
    createElement,
    useCallback: (fn) => fn,
    useEffect: () => undefined,
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
    useState: (value) => [typeof value === 'function' ? value() : value, () => undefined],
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
}

test('client factory registers the tab, its body, and the full-screen player', async () => {
  const loaded = []
  globalThis.window = {
    __ModuleLoader__: {
      load(payload) {
        loaded.push(payload)
      },
    },
  }

  const styleTags = []
  globalThis.document = {
    createElement(tag) {
      return {
        tag,
        dataset: {},
        textContent: '',
        remove() {
          const index = styleTags.indexOf(this)
          if (index >= 0) styleTags.splice(index, 1)
        },
      }
    },
    head: {
      appendChild(node) {
        styleTags.push(node)
      },
    },
  }

  await import('../client.js')
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, 'dsh-flashcards')

  const react = stubReact()
  const factory = loaded[0].factory
  const plugin = factory((request) => {
    if (request === 'react') return react
    throw new Error(`unexpected require ${request}`)
  })

  assert.deepEqual(plugin.inject, ['slots', 'sidebarRightTabs', 'locale'])

  const effects = []
  const tabTypes = []
  const slotRegistrations = []
  const localeRegistrations = []
  let translateBound = ''
  const ctx = {
    effect(fn, label) {
      const disposer = fn()
      effects.push({ label, disposer })
      return disposer
    },
    locale: {
      register(namespace, dictionaries) {
        localeRegistrations.push({ namespace, dictionaries })
        return () => undefined
      },
      bind(namespace) {
        translateBound = namespace
        return (key) => key
      },
      subscribe() {
        return () => undefined
      },
    },
    sidebarRightTabs: {
      register(definition) {
        tabTypes.push(definition)
        return () => undefined
      },
    },
    slots: {
      inject(owner, callback) {
        const disposer = callback()
        slotRegistrations.push({ owner, disposer })
        return () => undefined
      },
      register(options, component) {
        slotRegistrations.push({ options, component })
        return () => undefined
      },
    },
  }

  plugin.apply(ctx)

  assert.equal(translateBound, 'dsh-flashcards')
  assert.equal(localeRegistrations.length, 1)
  assert.equal(localeRegistrations[0].namespace, 'dsh-flashcards')
  assert.ok(localeRegistrations[0].dictionaries.zh.tabTitle)
  assert.ok(localeRegistrations[0].dictionaries.en.tabTitle)

  assert.equal(tabTypes.length, 1)
  assert.equal(tabTypes[0].id, 'dsh-flashcards/panel')
  assert.equal(tabTypes[0].kind, 'dsh-flashcards')
  assert.equal(tabTypes[0].guide.length, 1)
  assert.equal(tabTypes[0].guide[0].order, 66)

  const pane = slotRegistrations.find((entry) => entry.options?.name === 'sidebar.right.pane.tab')
  assert.ok(pane !== undefined)
  assert.equal(pane.options.key, 'dsh-flashcards/panel')
  assert.equal(typeof pane.component, 'function')

  const overlay = slotRegistrations.find((entry) => entry.options?.name === 'shell.overlay')
  assert.ok(overlay !== undefined)
  assert.equal(overlay.options.id, 'dsh-flashcards/player')
  assert.equal(typeof overlay.component, 'function')

  const styleEffect = effects.find((entry) => entry.label === 'dsh-flashcards: styles')
  assert.ok(styleEffect !== undefined)
  assert.equal(styleTags.length, 1)
  assert.ok(styleTags[0].textContent.includes('.fc-overlay'))
  styleEffect.disposer()
  assert.equal(styleTags.length, 0)

  const internals = plugin.__internals
  assert.ok(internals !== undefined)

  const deck = {
    id: 'deck-1',
    cards: [
      { id: 'c1', front: 'a', back: 'b' },
      { id: 'c2', front: 'c', back: 'd' },
      { id: 'c3', front: 'e', back: 'f' },
    ],
    marks: {
      c1: { state: 'known', seenCount: 1 },
      c2: { state: 'again', seenCount: 2 },
    },
  }

  assert.deepEqual(
    internals.cardsFor(deck, 'missed').map((card) => card.id),
    ['c2'],
  )
  assert.deepEqual(
    internals.cardsFor(deck, 'all').map((card) => card.id),
    ['c1', 'c2', 'c3'],
  )
  assert.equal(internals.startIndex(deck.cards, 'c2'), 1)
  assert.equal(internals.startIndex(deck.cards, 'missing'), 0)
  assert.equal(internals.startIndex(deck.cards, null), 0)

  const summary = internals.summarizeDeck(deck)
  assert.deepEqual(summary, {
    cardCount: 3,
    known: 1,
    again: 1,
    seen: 2,
    unseen: 1,
  })

  const shuffled = internals.shuffleCards(deck.cards)
  assert.equal(shuffled.length, deck.cards.length)
  assert.deepEqual(
    [...shuffled].map((card) => card.id).sort(),
    ['c1', 'c2', 'c3'],
  )
  assert.notEqual(shuffled, deck.cards)
})
