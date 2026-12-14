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
  const copies = new Map<string, string>()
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
    async download(_path, attachment) {
      const sample = samples[attachment.id]
      if (sample !== undefined) {
        const asset = await Asset.fromModule(sample).downloadAsync()
        return asset.localUri ?? asset.uri
      }
      const copy = copies.get(attachment.id)
      if (!copy) throw new Error('No local bytes for this fixture attachment.')
      return copy
    },
    release(file: LocalFile) {
      if (file.temporary) void fs().deleteAsync(file.uri, { idempotent: true }).catch(() => {})
    },
  }
}
