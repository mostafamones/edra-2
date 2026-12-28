// Wire types for the staff lessons API (web/docs/api/learning.openapi.yaml, `src/modules/content/v1.ts`).

import type { ArtworkFields } from '../../design/artwork/resolve.ts'

export type LessonState = 'draft' | 'review' | 'published' | 'archived'
export type ItemKind = 'explanation' | 'document' | 'assessment' | 'answer'

/** Presentation hints only; the server rechecks every command. */
export interface LessonActions {
  edit: boolean
  save_version: boolean
  submit: boolean
  publish: boolean
  schedule: boolean
  request_changes: boolean
  archive: boolean
  restore: boolean
}

export interface LessonRow extends ArtworkFields {
  id: string
  title: string
  state: LessonState
  in_review: boolean
  program_id: string
  section_id: string | null
  section_path: string[]
  position: number | null
  version: number
  published_version: number
  published_revision: number
  changed: boolean
  mine: boolean
  access_days: number
  material: { videos: number; documents: number; assessments: number; answers: number }
  schedule: { state: string; scheduled_for: string } | null
  actions: LessonActions
}

export interface Program { id: string; level_id: string; level_name: string; track_id: string | null; track_name: string | null }

export interface Catalog {
  years: { id: string; start_year: number; closed: boolean }[]
  academic_year: { id: string; start_year: number; closed: boolean } | null
  manager: boolean
  programs: Program[]
  sections: (ArtworkFields & { id: string; program_id: string; name: string; path: string[] })[]
  lessons: LessonRow[]
}

export interface DraftItem {
  id: string
  kind: ItemKind
  title: string
  asset_id?: string
  assessment_kind?: 'assignment' | 'exam'
  assessment_id?: string
  attached?: true
}

/** A lesson requirement: prior activation of a lesson, or an official submission of one of its assessments. */
export interface Prerequisite {
  lesson_id: string
  kind: 'access' | 'assignment' | 'exam'
  assessment_id?: string
}

/** The working draft document; unknown keys are kept as read and sent back unchanged. */
export interface LessonDocument {
  title: string
  description: string
  access_days: number
  items: DraftItem[]
  coupon_type_id?: string | null
  prerequisites?: Prerequisite[]
  type_id?: string
  [key: string]: unknown
}

/** GET .../lessons/{id}/requirement-options: the settings choices (the server applies scope and cycle rules). */
export interface RequirementOptions {
  coupon_types: { id: string; name: string }[]
  lesson_types: { id: string; name: string; retired: boolean }[]
  lessons: { id: string; title: string; assessments: { id: string; kind: 'assignment' | 'exam'; title: string }[] | null }[]
}

export type AssetStatus = 'uploading' | 'processing' | 'ready' | 'failed' | 'deleting' | string

export interface LessonAsset {
  id: string
  kind: 'video' | 'document' | string
  name: string
  mime: string | null
  status: AssetStatus
  duration_seconds: number | null
  attached: boolean
  lesson_id: string
}

export interface LessonDetail extends ArtworkFields {
  id: string
  state: LessonState
  in_review: boolean
  review_requested_at: string | null
  version: number
  published_version: number
  published_revision: number
  changed: boolean
  planned_publication_date: string | null
  updated_at: string
  mine: boolean
  program: { id: string; academic_year_id: string; level_id: string; track_id: string | null; label: string; closed: boolean }
  draft: LessonDocument
  assets: LessonAsset[]
  feedback: { id: string; body: string; author_id: string; created_at: string }[]
  revisions: { revision: number; published_at: string; title: string | null }[]
  actions: LessonActions
}

export interface LessonHistory {
  drafts: { kind: 'created' | 'saved' | 'version'; at: string; by: { id: string; name: string | null } | null; title: string | null }[]
  revisions: { revision: number; at: string; by: { id: string; name: string | null } | null; saved_at: string | null; title: string | null }[]
  /** The web's timeline (newer servers): publications own the saves before them, with what changed. */
  entries?: HistoryEntry[]
}

export interface HistoryEntry {
  key: string
  kind: 'published' | 'draft'
  at: string
  /** Null for an unrecorded author. `avatar_url` is a short-lived signed URL. */
  creators: ({ id: string; name: string | null; avatar_url: string | null } | null)[]
  saves: number
  version: boolean
  scheduled: boolean
  summary: { headline: string; fields: string[]; lines: string[]; details: string[] } | null
}

export interface Publication {
  schedule: { generation: number; state: 'pending' | 'published' | 'cancelled' | 'stopped'; scheduled_for: string; next_attempt_at: string | null; reason: string | null } | null
  candidate: { lesson_version: number } | null
}

export interface AssessmentOption { id: string; title: string; kind: 'assignment' | 'exam' }
