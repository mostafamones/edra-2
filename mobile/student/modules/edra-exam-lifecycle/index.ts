import { requireOptionalNativeModule } from "expo";

/**
 * What the device reported for one absence. `tracked`: observed from its start. `lockDetectable`: a lock would
 * have been seen. Incomplete evidence leaves the absence unclassified; nothing here ever counts one by itself.
 */
export type AbsenceHints = { tracked: boolean; lockDetectable: boolean; locked: boolean; call: boolean };

type NativeModule = {
  beginAbsence(): void;
  endAbsence(): Promise<AbsenceHints>;
  setKeepAwake(on: boolean): void;
};

/**
 * The exam lifecycle module, or null in a client built before it existed (then no lock or call is
 * recognized and the screen may auto-lock; rebuild the development client).
 */
export const EdraExamLifecycle = requireOptionalNativeModule<NativeModule>("EdraExamLifecycle");
