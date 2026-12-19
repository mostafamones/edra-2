import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Db } from "@/lib/supabase/authority";

import { studentAcademySchema } from "../enrollment/types";

/**
 * The signed-in student's academy cards (`list_my_student_cards`): academy identity and banner artwork,
 * open year, access state, current record placement and the scanner-compatible student code. The
 * database derives the account from the session and returns the code only while attendance check-in
 * by code would accept it, so nothing here decides validity.
 */
export const studentCardSchema = z.object({
  academy: z.object({
    id: z.guid(), name: z.string(), slug: z.string(), icon: z.string(),
    bannerArtwork: z.string().nullable(), bannerColor: z.string().nullable(),
  }),
  startYear: z.number().int().nullable(),
  access: studentAcademySchema.shape.access,
  record: z.object({
    fullName: z.string(),
    levelName: z.string().nullable(),
    trackName: z.string().nullable(),
    groupName: z.string().nullable(),
    participationType: z.enum(["in_person", "online_only"]),
  }).nullable(),
  studentCode: z.string().nullable(),
});
export type StudentCard = z.infer<typeof studentCardSchema>;

/** Cards for every connected academy, in academy-name order; null when the read failed. */
export async function readMyStudentCards(db: Db): Promise<StudentCard[] | null> {
  const { data, error } = await db.rpc("list_my_student_cards");
  if (error) return null;
  const parsed = studentCardSchema.array().safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * The ID card contract. Only academies with a current-year record have an ID. The QR payload is the
 * bare student code, exactly what the instructor scanner reads and normalizes (trim, uppercase,
 * `^[A-Z0-9-]{1,20}$`); no credential, URL or other personal data is encoded. No code, no payload.
 */
export function idCard(card: StudentCard) {
  if (!card.record) return null;
  return {
    academy: card.academy,
    startYear: card.startYear,
    access: card.access,
    record: { fullName: card.record.fullName, levelName: card.record.levelName },
    details: { trackName: card.record.trackName, groupName: card.record.groupName, participationType: card.record.participationType },
    studentCode: card.studentCode,
    qrPayload: card.studentCode,
  };
}
