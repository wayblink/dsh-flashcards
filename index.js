/**
 * Host half of dsh-flashcards.
 *
 * Owns one JSON document (`<DSH_HOME>/dsh-flashcards.json`), the loopback routes
 * the browser panel talks to, and the `flashcards` tool the model calls after it
 * has written the cards. The plugin never calls a model itself: generation is the
 * conversation's job; this half only validates, stores, and serves.
 *
 * @module dsh-flashcards
 */

import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  createDeck,
  deleteCard,
  deleteDeck,
  emptyState,
  fail,
  findDeck,
  listDecks,
  markCard,
  setProgress,
  updateCard,
} from './lib/model.js'
import { readStore, writeStore } from './lib/store.js'

export const name = 'dsh-flashcards'

/** The loopback web server is the only required service (the tool is optional). */
export const inject = ['webServer']

const BASE = '/api/dsh-flashcards'
const ROUTE_STATE = `${BASE}/state`
const ROUTE_DECK = `${BASE}/deck`
const ROUTE_ACTION = `${BASE}/action`
const MAX_BODY_BYTES = 256 * 1024
const WRITE_HEADER = 'x-dsh-flashcards-write'

/**
 * @param {any} ctx
 */
export function apply(ctx) {
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const storePath = join(home, 'dsh-flashcards.json')

  /** @type {ReturnType<typeof emptyState>} */
  let state = emptyState()
  /** @type {Error | null} */
  let loadError = null
  /** Serializes store mutations (never two writers). */
  let queue = Promise.resolve()

  /** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
  const serialize = (task) => {
    const next = queue.then(task, task)
    queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  const ready = serialize(async () => {
    try {
      state = await readStore(storePath)
    } catch (error) {
      loadError = error
      state = emptyState()
    }
  })

  async function ensureReady() {
    await ready
    if (loadError !== null) throw loadError
  }

  /**
   * Mutate the in-memory state, persist it, and roll back when the write fails.
   * The whole read-modify-write runs inside the serialization queue.
   *
   * @template T
   * @param {() => T} change
   * @returns {Promise<T>}
   */
  const mutate = (change) =>
    serialize(async () => {
      await ensureReady()
      const before = structuredClone(state)
      const result = change()
      try {
        await writeStore(storePath, state)
      } catch (error) {
        state = before
        throw error
      }
      return result
    })

  /**
   * The one operation table shared by the browser action route and the tool.
   *
   * @param {Record<string, any>} payload
   * @returns {Promise<{status: number, body: Record<string, any>}>}
   */
  async function performAction(payload) {
    const op = String(payload?.op ?? '')
    if (op === 'create') {
      const deck = await mutate(() =>
        createDeck(state, payload, {
          id: randomUUID(),
          now: new Date().toISOString(),
        }),
      )
      return { status: 201, body: { deck } }
    }
    if (op === 'mark') {
      const deck = await mutate(() =>
        markCard(
          state,
          String(payload?.deckId ?? ''),
          String(payload?.cardId ?? ''),
          String(payload?.state ?? ''),
        ),
      )
      return { status: 200, body: { deck } }
    }
    if (op === 'progress') {
      await mutate(() =>
        setProgress(state, String(payload?.deckId ?? ''), {
          cardId: payload?.cardId ?? null,
          mode: payload?.mode ?? null,
        }),
      )
      return { status: 200, body: { ok: true } }
    }
    if (op === 'updateCard') {
      const deck = await mutate(() =>
        updateCard(
          state,
          String(payload?.deckId ?? ''),
          String(payload?.cardId ?? ''),
          payload?.card ?? payload,
        ),
      )
      return { status: 200, body: { deck } }
    }
    if (op === 'deleteCard') {
      const deck = await mutate(() =>
        deleteCard(state, String(payload?.deckId ?? ''), String(payload?.cardId ?? '')),
      )
      return { status: 200, body: { deck } }
    }
    if (op === 'deleteDeck') {
      await mutate(() => deleteDeck(state, String(payload?.deckId ?? '')))
      return { status: 200, body: { ok: true } }
    }
    throw fail('invalid_payload', `unknown action ${JSON.stringify(op)}`)
  }

  // ---------------------------------------------------------------- routes

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: ROUTE_STATE,
        handler: guardRoute(async (_request, response) => {
          await ensureReady()
          sendJson(response, 200, { decks: state.decks, now: Date.now() })
        }),
      }),
    'dsh-flashcards: state route',
  )

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: ROUTE_DECK,
        handler: guardRoute(async (request, response) => {
          await ensureReady()
          const url = new URL(request.url ?? ROUTE_DECK, 'http://127.0.0.1')
          const deck = findDeck(state, url.searchParams.get('id') ?? '')
          if (deck === undefined) {
            sendJson(response, 404, { error: 'not_found', message: 'deck not found' })
            return
          }
          sendJson(response, 200, { deck })
        }),
      }),
    'dsh-flashcards: deck route',
  )

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: ROUTE_ACTION,
        handler: guardRoute(async (request, response) => {
          await ensureReady()
          const payload = await readJsonBody(request)
          const result = await performAction(payload)
          sendJson(response, result.status, result.body)
        }),
      }),
    'dsh-flashcards: action route',
  )

  // ------------------------------------------------------------------ tool

  // The model-facing surface. Registered lazily so a deployment without the tool
  // registry still gets the panel.
  ctx.inject(['tools'], (toolCtx) => {
    const tools = toolCtx.get('tools')
    if (tools === undefined) return
    ctx.effect(() => {
      try {
        return tools.register(flashcardsTool())
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-flashcards] flashcards registration failed: ${messageOf(error)}`)
        return undefined
      }
    }, 'dsh-flashcards: flashcards tool')
  })

  /**
   * `flashcards` — the model writes the cards, the Host validates and stores them.
   * The definition is hand-written (no `@deepseek-ai/dsh-tools` import) so the
   * bundle depends on nothing but Node builtins.
   */
  function flashcardsTool() {
    return {
      name: 'flashcards',
      description:
        'Create and read flashcard decks shown in the DSH right sidebar (the “闪卡” tab). Use action=create when the user asks to turn the current conversation or a document into flashcards. Write 1-30 atomic cards: front is a question or term, back is a 1-2 sentence answer, optional hint, optional verbatim source quote. Do not make multiple-choice cards and do not merge two facts into one card. After creating, tell the user the deck title and that it is in the right sidebar “闪卡” tab.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: {
            type: 'string',
            enum: ['create', 'list', 'get'],
            description: 'The operation.',
          },
          title: {
            type: 'string',
            description: 'Deck title, 1-120 characters. Defaults to “对话 · 闪卡”.',
          },
          source: {
            type: 'string',
            description: 'Where the cards come from, e.g. “当前对话” or a file path.',
          },
          cards: {
            type: 'array',
            description:
              'The cards to save. 1-30 items; each item is one atomic recall point. Required for action=create.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                // Accepted and ignored: ids belong to the Host, but a model that
                // volunteers one should not have the whole deck rejected.
                id: { type: 'string', description: 'Ignored; ids are assigned by the Host.' },
                front: { type: 'string', description: 'Question, term, or completion cue.' },
                back: { type: 'string', description: 'A 1-2 sentence answer.' },
                hint: { type: 'string', description: 'Optional short hint shown before flipping.' },
                quote: {
                  type: 'string',
                  description: 'Optional verbatim sentence from the source that supports the answer.',
                },
              },
              required: ['front', 'back'],
            },
          },
          id: {
            type: 'string',
            description: 'Deck id for action=get.',
          },
        },
        // `required` is a JSON Schema array of property names, not a flag.
        required: ['action'],
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            text: { type: 'string' },
          },
          required: ['ok', 'text'],
          additionalProperties: false,
        },
        render: (_args, value) => [{ type: 'text', text: value.text }],
      },
      async execute(args) {
        try {
          await ensureReady()
          const action = String(args?.action ?? '')
          if (action === 'list') {
            return answer({ decks: listDecks(state) })
          }
          if (action === 'get') {
            const deck = findDeck(state, String(args?.id ?? ''))
            if (deck === undefined) return failure('deck not found')
            return answer({ deck })
          }
          if (action === 'create') {
            let cards = args?.cards
            if (typeof cards === 'string') {
              try {
                cards = JSON.parse(cards)
              } catch {
                return failure('cards is not valid JSON')
              }
            }
            const result = await performAction({
              op: 'create',
              title: args?.title,
              source: args?.source,
              cards,
            })
            const deck = result.body.deck
            return answer({
              deckId: deck.id,
              title: deck.title,
              cardCount: deck.cards.length,
              message: `Created “${deck.title}” with ${deck.cards.length} cards. The deck is in the right-sidebar 闪卡 tab.`,
            })
          }
          return failure(`unknown action ${JSON.stringify(action)}`)
        } catch (error) {
          return failure(messageOf(error))
        }
      },
    }
  }
}

/**
 * Wrap a route with the shared checks: same-origin on writes, JSON body, and the
 * panel's own header (which makes a cross-site form POST impossible).
 *
 * @param {(request: any, response: any) => Promise<void>} handler
 */
function guardRoute(handler) {
  return async (request, response) => {
    try {
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { allow: 'GET, POST, OPTIONS' })
        response.end()
        return
      }
      if (request.method === 'POST' && !isSameOrigin(request)) {
        sendJson(response, 403, { error: 'cross_origin', message: 'cross-origin writes are refused' })
        return
      }
      if (request.method === 'POST' && request.headers[WRITE_HEADER] !== '1') {
        sendJson(response, 403, {
          error: 'missing_write_header',
          message: `missing ${WRITE_HEADER} header`,
        })
        return
      }
      await handler(request, response)
    } catch (error) {
      const code = /** @type {any} */ (error)?.code
      if (code === 'store_corrupt') {
        sendJson(response, 500, { error: 'store_corrupt', message: messageOf(error) })
        return
      }
      if (code === 'too_large') {
        sendJson(response, 400, { error: 'too_large', message: 'request body is too large' })
        return
      }
      if (code === 'invalid_json') {
        sendJson(response, 400, { error: 'invalid_json', message: 'body is not JSON' })
        return
      }
      if (code === 'not_found') {
        sendJson(response, 404, { error: 'not_found', message: messageOf(error) })
        return
      }
      if (typeof code === 'string' && code.startsWith('invalid_')) {
        sendJson(response, 400, { error: code, message: messageOf(error) })
        return
      }
      sendJson(response, 500, { error: 'internal_error', message: messageOf(error) })
    }
  }
}

/** Same-origin check for writes (mirrors dsh-scripts / dsh-phrase). */
function isSameOrigin(request) {
  const origin = typeof request.headers?.origin === 'string' ? request.headers.origin : ''
  if (origin === '') return true
  try {
    return new URL(origin).host === request.headers.host
  } catch {
    return false
  }
}

/** Read one bounded JSON body. */
function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    if (request.method !== 'POST') {
      reject(Object.assign(new Error('method_not_allowed'), { code: 'invalid_json' }))
      return
    }
    const type = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (type !== 'application/json') {
      reject(Object.assign(new Error('expected application/json'), { code: 'invalid_json' }))
      return
    }
    /** @type {Buffer[]} */
    const chunks = []
    let length = 0
    request.on('data', (chunk) => {
      length += chunk.length
      if (length > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('too_large'), { code: 'too_large' }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' }))
      }
    })
    request.on('error', (error) => reject(error))
  })
}

/**
 * @param {any} response
 * @param {number} status
 * @param {unknown} value
 */
function sendJson(response, status, value) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(value))
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function answer(value) {
  return { ok: true, text: JSON.stringify(value, null, 2) }
}

function failure(message) {
  return { ok: false, text: JSON.stringify({ ok: false, message }, null, 2) }
}
