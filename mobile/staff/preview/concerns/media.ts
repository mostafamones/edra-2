// Fixture media for the preview: "uploads" copy the chosen file into a preview cache folder and mark the in-memory
// reservation as arrived; nothing is sent anywhere. Downloads resolve the bundled synthetic samples or those copies.
import { Asset } from 'expo-asset'
import type { ConcernMedia, LocalFile } from '../../src/features/concerns/models.ts'
import type { FixtureUpload } from './backend.ts'
import { SAMPLE_IMAGE, SAMPLE_PDF, SAMPLE_VOICE } from './fixtures.ts'

const samples: Record<string, number> = {
  [SAMPLE_VOICE.id]: require('./assets/sample-voice.wav'),
  [SAMPLE_IMAGE.id]: require('./assets/seating-plan.png'),
  [SAMPLE_PDF.id]: require('./assets/timetable.pdf'),
}

export function fixtureMedia(uploads: Map<string, FixtureUpload>): ConcernMedia {
  const fs = () => require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
  const folder = () => `${fs().cacheDirectory}concern-preview/`
  const remove = (uri: string) => {
    for (const path of [uri, `${uri}.caf`]) void fs().deleteAsync(path, { idempotent: true }).catch(() => {})
  }
  const copies = new Map<string, string>()
  // Each preview launch starts clean: nothing from an earlier run stays on the device.
  void fs().deleteAsync(folder(), { idempotent: true }).catch(() => {})
  return {
    async upload(url: string, file: LocalFile) {
      const id = url.replace('fixture://upload/', '')
      await fs().makeDirectoryAsync(folder(), { intermediates: true }).catch(() => {})
      const copy = `${folder()}${id}`
      await fs().copyAsync({ from: file.uri, to: copy })
      copies.set(id, copy)
      const u = uploads.get(id)
      if (u) Object.assign(u, { arrived: true, durationSeconds: file.kind === 'voice' ? file.durationSeconds : null })
    },
    /** Each open gets its own copy, as the real adapter downloads a fresh file per open. */
    async download(_path, attachment, signal) {
      const sample = samples[attachment.id]
      let from = copies.get(attachment.id)
      if (sample !== undefined) {
        const asset = await Asset.fromModule(sample).downloadAsync()
        from = asset.localUri ?? asset.uri
      }
      if (!from) throw new Error('No local bytes for this fixture attachment.')
      await fs().makeDirectoryAsync(folder(), { intermediates: true }).catch(() => {})
      const opened = `${folder()}opened-${Math.random().toString(36).slice(2, 10)}-${attachment.id}`
      await fs().copyAsync({ from, to: opened })
      if (signal.aborted) {
        void fs().deleteAsync(opened, { idempotent: true }).catch(() => {})
        throw new Error('cancelled')
      }
      return opened
    },
    discard(uri: string) {
      if (uri.startsWith(`${folder()}opened-`)) remove(uri)
    },
    release(file: LocalFile) {
      if (file.temporary) remove(file.uri)
    },
  }
}
