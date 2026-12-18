/**
 * createdLeads.db.ts — App se banayi hui leads ka record
 *
 *   lead_id    — server ka asli LeadId
 *   offline_id — pehle ka placeholder (OFFLINE_...), online bani lead ke liye NULL
 *   released   — 0: My Tasks me rakho, server ki Assigned list me na ho tab bhi
 *                1: server ki list hi sahi maano (server ne lead bhej di, ya details submit ho gayi)
 */

import { getDb, run, select } from './db';

export const isOfflineLeadId = (leadId?: string | number | null): boolean =>
  String(leadId ?? '').startsWith('OFFLINE_');

/** OFFLINE_ id ka asli server id — abhi nahi mila toh wahi id wapas */
export const resolveLeadId = async (leadId: string): Promise<string> => {
  if (!isOfflineLeadId(leadId)) return leadId;
  const rows = await select<{ lead_id: string }>(
    'SELECT lead_id FROM created_leads WHERE offline_id = ? LIMIT 1',
    [leadId]
  );
  return rows[0]?.lead_id ?? leadId;
};

export const markLeadCreated = async (leadId: string): Promise<void> => {
  await run('INSERT OR IGNORE INTO created_leads (lead_id, released) VALUES (?, 0)', [leadId]);
};

export const releaseCreatedLead = async (leadId: string): Promise<void> => {
  await run('UPDATE created_leads SET released = 1 WHERE lead_id = ?', [leadId]);
};

/** Placeholder ko har jagah asli server id se badlo — sab ek transaction me */
export const replaceOfflineLeadId = async (
  offlineId: string,
  serverId: string,
  requestId: string
): Promise<void> => {
  await getDb().transaction(async (tx) => {
    // Vehicle details pehle hi submit ho chuki hain toh lead ko My Tasks me pakad ke mat rakho
    await tx.execute(
      `INSERT OR IGNORE INTO created_leads (lead_id, offline_id, released)
       VALUES (?, ?, EXISTS (SELECT 1 FROM pending_vehicle_details WHERE lead_id = ?))`,
      [serverId, offlineId, offlineId]
    );

    // OFFLINE_ id ke saath 'uploaded' mark hui photo server pe kisi lead se nahi judi — dobara bhejo
    await tx.execute(
      `UPDATE OR REPLACE image_captures
       SET lead_id = ?, upload_status = 'pending', retry_count = 0, uploaded_at = NULL,
           answer_status = CASE WHEN answer_data IS NOT NULL THEN 'pending' ELSE answer_status END
       WHERE lead_id = ?`,
      [serverId, offlineId]
    );

    await tx.execute(
      'UPDATE pending_vehicle_details SET lead_id = ?, payload = REPLACE(payload, ?, ?) WHERE lead_id = ?',
      [serverId, offlineId, serverId, offlineId]
    );

    // Server ki row pehle se hai toh wahi rakho, warna placeholder row ko asli bana do
    await tx.execute(
      `DELETE FROM status_leads WHERE id = ?
       AND EXISTS (SELECT 1 FROM status_leads WHERE status_type = 'AssignedLeads' AND id = ?)`,
      [offlineId, serverId]
    );
    await tx.execute(
      'UPDATE status_leads SET id = ?, lead_id = ?, lead_uid = ? WHERE id = ?',
      [serverId, serverId, requestId, offlineId]
    );
  });
};
