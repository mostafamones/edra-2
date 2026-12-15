/** "Assignments changed": one was created, saved, closed, reopened or archived; the Assignments list reloads. */
export const assignmentEvents = (() => {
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
