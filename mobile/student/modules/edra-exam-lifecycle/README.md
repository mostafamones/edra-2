# edra-exam-lifecycle (iOS and Android)

Local Expo module for the exam departure rules in [Student exams](../../docs/exams.md#lifecycle-classification). It reports what the device saw during an absence, and keeps the screen awake while answering. It never counts a departure itself: its evidence can only exempt an absence or leave it unclassified. An absence counts only when this evidence is complete. It adds no npm, CocoaPods or Gradle dependency, needs no permission and registers no background mode.

## Contract

`index.ts` exports `EdraExamLifecycle`, or `null` in a development client built before the module existed. `src/features/exams/production.ts` is the only caller.

| Function | Behavior |
| --- | --- |
| `beginAbsence()` | Android: marks the absence tracked and records whether the screen is already off or a call is active. iOS: no-op, because the absence starts natively on `willResignActive`. |
| `endAbsence()` | Resolves `{tracked, lockDetectable, locked, call}` for the absence and resets all four. |
| `setKeepAwake(on)` | iOS `isIdleTimerDisabled`; Android `FLAG_KEEP_SCREEN_ON` on the current activity. |

| Field | iOS | Android |
| --- | --- | --- |
| `tracked` | The absence was observed from `willResignActive`. A return from `inactive` alone resets it. | `beginAbsence` ran for this absence. |
| `lockDetectable` | True when a lock was seen. Otherwise true only with a passcode (`LAContext.canEvaluatePolicy(.deviceOwnerAuthentication)`) and a live background task 12 seconds after entering the background. A block that fires late after suspension finds the task expired and settles nothing. | True when the screen-off receiver registered. |
| `locked` | `protectedDataWillBecomeUnavailable` during the absence, or protected data already unavailable. | `ACTION_SCREEN_OFF` during the absence (receiver registered not exported), or the screen already off. |
| `call` | A CallKit call (cellular or VoIP) active or changing during the absence. | Audio mode in call, in communication, ringtone or call screening. |

The undocumented Darwin lock notifications (`com.apple.springboard.lockcomplete`) are deliberately not used: they risk App Review rejection.

## Verification

Not compiled or run on a device in this change: there was no macOS, Xcode or Android SDK. Rebuild the development client (`npm run prebuild`, then `npm run ios` / `npm run android`, then `npm run native:save`) and check on real phones: an app switch or Home lasting over 12 seconds counted once, a shorter one not counted; Control Center, notification shade, permission prompts, Face ID, camera, photo and document pickers, the power button, auto-lock (should not occur while answering), incoming and VoIP calls, and Android split screen not counted.
