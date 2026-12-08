/**
 * Persistent state of dsh-flashcards.
 *
 * One JSON document at `<DSH_HOME>/dsh-flashcards.json` holds every deck, its
 * cards, and the per-card marks. Writes are atomic (tmp + rename) and the Host
 * route serializes them, so two browser tabs cannot interleave a read-modify-write.
 *
 * @module dsh-flashcards/store
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { emptyState, normalizeState } from './model.js'

/** Read the store; a missing file is an empty document, malformed JSON throws. */
export async function readStore(file) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'ENOENT') return emptyState()
    throw error
  }
  try {
    return normalizeState(JSON.parse(raw))
  } catch {
    throw Object.assign(new Error('store_corrupt'), { code: 'store_corrupt', path: file })
  }
}

/** Replace the document atomically. */
export async function writeStore(file, state) {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  await rename(tmp, file)
}
