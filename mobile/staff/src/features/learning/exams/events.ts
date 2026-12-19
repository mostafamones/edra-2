/** "Exams changed": an exam was created, saved, scheduled, archived or results were announced; lists reload. */
export const examEvents = (() => {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    emit() {
      for (const listener of listeners) listener()
    },
  }
})()
