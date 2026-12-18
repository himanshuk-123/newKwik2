/**
 * imageCaptureDb.ts — Offline Image Queue
 *
 * Kya store hota hai:
 *   - leadId, side (card name), appColumn (API field name)
 *   - localPath — RNFS se save ki gayi image ka path
 *   - uploadStatus — 'pending' | 'uploading' | 'uploaded' | 'failed'
 *   - retryCount — max 3 retries
 *
 * Flow:
 *   Camera captures → saveImageCapture() → local file + DB entry
 *   Internet aata hai → uploadPendingImages() → API call → mark uploaded
 */

import { run, select } from './db';
import { resolveLeadId } from './createdLeads.db';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface CapturedImage {
  id: number;
  lead_id: string;
  side: string;           // Card name e.g. "Front Side"
  app_column: string;     // API field e.g. "FrontSideBase64" (from AppColumn)
  local_path: string;     // RNFS file path (file:// URI)
  upload_status: 'pending' | 'uploading' | 'uploaded' | 'failed';
  retry_count: number;
  media_type: 'image' | 'video';  // image ya video
  latitude: string | null;        // GPS lat at capture moment (string like old app)
  longitude: string | null;       // GPS long at capture moment (string like old app)
  captured_at: string | null;     // ISO timestamp at exact capture moment
  answer_data: string | null;     // JSON string of questionnaire payload
  answer_status: 'pending' | 'submitted' | null; // questionnaire submit status
  created_at: string;
  uploaded_at: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// SCHEMA — Migration v15 mein add karo db.ts ke MIGRATIONS array mein
// ─────────────────────────────────────────────────────────────────────────────

export const IMAGE_CAPTURES_TABLE = `
  CREATE TABLE IF NOT EXISTS image_captures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id TEXT NOT NULL,
    side TEXT NOT NULL,
    app_column TEXT NOT NULL,
    local_path TEXT NOT NULL,
    upload_status TEXT DEFAULT 'pending',
    retry_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    uploaded_at DATETIME,
    UNIQUE(lead_id, side)
  );
`;
// UNIQUE(lead_id, side) — ek lead ka ek side sirf ek hi baar hoga
// Retake karo → INSERT OR REPLACE se overwrite ho jayega

// ─────────────────────────────────────────────────────────────────────────────
// SAVE — Camera capture hone ke baad call karo
// ─────────────────────────────────────────────────────────────────────────────

export const saveImageCapture = async (params: {
  leadId: string;
  side: string;
  appColumn: string;
  localPath: string;
  mediaType?: 'image' | 'video';
  latitude?: string | null;
  longitude?: string | null;
  capturedAt?: string | null;   // ISO timestamp — exact capture moment
}): Promise<void> => {
  const { side, appColumn, localPath, mediaType = 'image', latitude = null, longitude = null, capturedAt = null } = params;
  // Screen khuli rehte hue lead ko server id mil gaya ho toh asli id pe save karo
  const leadId = await resolveLeadId(params.leadId);

  await run(
    `INSERT OR REPLACE INTO image_captures
      (lead_id, side, app_column, local_path, upload_status, retry_count, media_type, latitude, longitude, captured_at, created_at, uploaded_at)
     VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, CURRENT_TIMESTAMP, NULL)`,
    [leadId, side, appColumn, localPath, mediaType, latitude, longitude, capturedAt]
  );

  console.log(`[ImageDB] Saved: ${side} (${mediaType}) for lead ${leadId}`, { latitude, longitude, capturedAt , localPath, appColumn});
};

// ─────────────────────────────────────────────────────────────────────────────
// GET ALL for a lead — ValuationPage pe progress dikhane ke liye
// ─────────────────────────────────────────────────────────────────────────────

export const getCapturedImagesForLead = async (
  leadId: string
): Promise<CapturedImage[]> => {
  return select<CapturedImage>(
    'SELECT * FROM image_captures WHERE lead_id = ? ORDER BY created_at ASC',
    [await resolveLeadId(leadId)]
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// GET PENDING — Upload queue ke liye
// ─────────────────────────────────────────────────────────────────────────────

export const getPendingImages = async (): Promise<CapturedImage[]> => {
  return select<CapturedImage>(
    `SELECT * FROM image_captures
     WHERE (
       (upload_status IN ('pending', 'failed') AND retry_count < 3)
       OR (upload_status = 'uploading' AND created_at < datetime('now', '-5 minutes'))
     )
     AND lead_id NOT LIKE 'OFFLINE_%'
     ORDER BY created_at ASC`
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// STATUS UPDATE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export const markUploading = async (id: number): Promise<void> => {
  await run(
    "UPDATE image_captures SET upload_status = 'uploading' WHERE id = ?",
    [id]
  );
};

export const markUploaded = async (id: number): Promise<void> => {
  await run(
    "UPDATE image_captures SET upload_status = 'uploaded', uploaded_at = CURRENT_TIMESTAMP WHERE id = ?",
    [id]
  );
};

export const markFailed = async (id: number): Promise<void> => {
  await run(
    "UPDATE image_captures SET upload_status = 'failed', retry_count = retry_count + 1 WHERE id = ?",
    [id]
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// STATS — Sync screen ya indicator ke liye
// ─────────────────────────────────────────────────────────────────────────────

export const getImageStats = async (): Promise<{
  total: number;
  pending: number;
  uploaded: number;
  failed: number;
}> => {
  const rows = await select<{ upload_status: string; count: number }>(
    `SELECT upload_status, COUNT(*) as count FROM image_captures GROUP BY upload_status`
  );

  const stats = { total: 0, pending: 0, uploaded: 0, failed: 0 };
  for (const row of rows) {
    stats.total += row.count;
    if (row.upload_status === 'pending' || row.upload_status === 'uploading') stats.pending += row.count;
    else if (row.upload_status === 'uploaded') stats.uploaded += row.count;
    else if (row.upload_status === 'failed') stats.failed += row.count;
  }
  return stats;
};

// ─────────────────────────────────────────────────────────────────────────────
// RECOVERY — App restart par stuck 'uploading' wale reset karo
// ─────────────────────────────────────────────────────────────────────────────

export const resetStuckUploads = async (): Promise<number> => {
  await run(
    "UPDATE image_captures SET upload_status = 'pending' WHERE upload_status = 'uploading'"
  );
  const rows = await select<{ count: number }>(
    `SELECT changes() as count`
  );
  const count = rows[0]?.count ?? 0;
  if (count > 0) {
    console.log(`[imageCaptureDb] ♻️ Reset ${count} stuck 'uploading' → 'pending'`);
  }
  return count;
};

// ─────────────────────────────────────────────────────────────────────────────
// PENDING COUNT — Badge ke liye
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 3 baar fail hui images ko phir se queue me daalo (app start pe).
 * Warna wo hamesha 'failed' rehti thi aur lead ki vehicle details kabhi submit nahi hoti thi.
 */
export const resetFailedUploads = async (): Promise<void> => {
  await run(
    "UPDATE image_captures SET retry_count = 0 WHERE upload_status = 'failed' AND retry_count >= 3",
    []
  );
};

export const getPendingCount = async (): Promise<number> => {
  const rows = await select<{ count: number }>(
    `SELECT COUNT(*) as count FROM image_captures
     WHERE upload_status IN ('pending', 'failed')`
  );
  return rows[0]?.count ?? 0;
};

// ─────────────────────────────────────────────────────────────────────────────
// PENDING COUNT PER LEAD
// ─────────────────────────────────────────────────────────────────────────────

export const getPendingCountByLead = async (): Promise<
  Array<{ lead_id: string; count: number }>
> => {
  const rows = await select<{ lead_id: string; count: number }>(
    `SELECT lead_id, COUNT(*) as count FROM image_captures
     WHERE upload_status IN ('pending', 'failed')
     GROUP BY lead_id
     ORDER BY count DESC`
  );
  return rows;
};

export const getPendingCountForLead = async (leadId: string): Promise<number> => {
  const rows = await select<{ count: number }>(
    `SELECT COUNT(*) as count FROM image_captures
     WHERE lead_id = ? AND upload_status IN ('pending', 'failed')`,
    [leadId]
  );
  return rows[0]?.count ?? 0;
};

// ─────────────────────────────────────────────────────────────────────────────
// GET PENDING FOR A SPECIFIC LEAD — pre-submit sync ke liye
// ─────────────────────────────────────────────────────────────────────────────

export const getPendingImagesForLead = async (
  leadId: string
): Promise<CapturedImage[]> => {
  return select<CapturedImage>(
    `SELECT * FROM image_captures
     WHERE lead_id = ? AND upload_status IN ('pending', 'failed')
     AND lead_id NOT LIKE 'OFFLINE_%'
     ORDER BY created_at ASC`,
    [leadId]
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// QUESTIONNAIRE ANSWERS — Image ke saath locally store karo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Save questionnaire answer for a side (linked to its image capture row)
 * answer_data = JSON string of the payload
 * answer_status = 'pending' | 'submitted'
 */
export const saveQuestionnaireAnswer = async (
  leadId: string,
  side: string,
  answerData: Record<string, any>
): Promise<void> => {
  const json = JSON.stringify(answerData);
  await run(
    `UPDATE image_captures
     SET answer_data = ?, answer_status = 'pending'
     WHERE lead_id = ? AND side = ?`,
    [json, await resolveLeadId(leadId), side]
  );
  console.log(`[ImageDB] 💾 Saved questionnaire answer for ${side} (lead: ${leadId})`);
};

/**
 * Get all images that have pending questionnaire answers (image already uploaded)
 */
export const getPendingAnswers = async (): Promise<CapturedImage[]> => {
  return select<CapturedImage>(
    `SELECT * FROM image_captures
     WHERE answer_data IS NOT NULL AND answer_status = 'pending' AND upload_status = 'uploaded'
     AND lead_id NOT LIKE 'OFFLINE_%'
     ORDER BY created_at ASC`
  );
};

/**
 * Mark answer as submitted after API success
 */
export const markAnswerSubmitted = async (id: number): Promise<void> => {
  await run(
    `UPDATE image_captures SET answer_status = 'submitted' WHERE id = ?`,
    [id]
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// CLEANUP — Lead ki saari images + vehicle details sync ho gayi toh delete karo
// ─────────────────────────────────────────────────────────────────────────────

export const deleteUploadedImagesForLead = async (leadId: string): Promise<number> => {
  await run(
    `DELETE FROM image_captures WHERE lead_id = ? AND upload_status = 'uploaded'`,
    [leadId]
  );
  const rows = await select<{ count: number }>('SELECT changes() as count');
  const count = rows[0]?.count ?? 0;
  if (count > 0) {
    console.log(`[ImageDB] 🧹 Cleaned up ${count} uploaded images for lead ${leadId}`);
  }
  return count;
};