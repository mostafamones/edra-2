import "@tanstack/react-start/server-only";
import { contentResult } from "../data";
import { learningCaller } from "../access/data";
import { saveLearningProgress, startLearningProgress } from "./student";

export async function startVideoProgress(value: unknown) {
  return contentResult(async () => startLearningProgress(value, await learningCaller()));
}

export async function saveVideoProgress(value: unknown) {
  return contentResult(async () => saveLearningProgress(value, await learningCaller()));
}
