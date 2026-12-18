/**
 * LeadService — API call + DB save/get for leads
 * Generic approach: ek hi table `status_leads` with `status_type` column
 * Har status ke liye same functions — no repetition
 */

import { run, select, runBatch } from '../database/db';
import type { CreateLeadResponse, LeadListStatuswiseResponse, LeadRecord } from './types';
import { apiCall, APP_VERSION } from './ApiClient';
import { LEAD_STATUS_ID_MAP, type LeadStatusType } from '../constants/LeadStats';
import { incrementOfflineAssignedLeadCount } from './DashboardService';
import { submitCreateLeadApi } from './CreateLead';
import {
  isOfflineLeadId,
  markLeadCreated,
  replaceOfflineLeadId,
  resolveLeadId,
} from '../database/createdLeads.db';

// ─── API CALL ────────────────────────────────────────────────────────────────

// Server ab list ko pages me bhejta hai (PageNumber/PageSize na bhejo toh sirf 10 rows).
// Isliye saare pages laao aur ek list bana ke return karo — callers ke liye response same shape.
const LEAD_PAGE_SIZE = 100;
const MAX_LEAD_PAGES = 50; // safety: 5000 leads tak, infinite loop se bachne ke liye

export const fetchLeadListStatuswiseApi = async (
  token: string,
  params: { StatusId?: number } = {}
): Promise<LeadListStatuswiseResponse> => {
  const statusId = params.StatusId ?? 0;
  const allRows: LeadRecord[] = [];
  const seenIds = new Set<string>();
  let firstResponse: LeadListStatuswiseResponse | null = null;
  let pagesWithoutNewRows = 0;

  for (let page = 0; page < MAX_LEAD_PAGES; page++) {
    const res = await apiCall<LeadListStatuswiseResponse>('LeadListStatuswise', token, {
      Version: APP_VERSION,
      StatusId: statusId,
      PageNumber: page,
      PageSize: LEAD_PAGE_SIZE,
    });
    if (!firstResponse) firstResponse = res;

    const rows = res?.DataRecord ?? [];
    if (!rows.length) break;

    let added = 0;
    for (const row of rows) {
      const key = String(row.Id);
      if (!seenIds.has(key)) {
        seenIds.add(key);
        allRows.push(row);
        added++;
      }
    }

    // PageNumber 0-based hai ya 1-based pata nahi — page 0 aur 1 same aaye toh ek baar aage try karo
    pagesWithoutNewRows = added === 0 ? pagesWithoutNewRows + 1 : 0;
    const total = Number(res.TotalCount) || 0;
    if (
      rows.length < LEAD_PAGE_SIZE ||
      (total > 0 && allRows.length >= total) ||
      pagesWithoutNewRows >= 2
    ) {
      break;
    }
  }

  if (!firstResponse) {
    throw new Error('LeadListStatuswise: no response');
  }
  if (firstResponse.DataRecord?.length) {
    console.log(`[LEAD] StatusId ${statusId}: fetched ${allRows.length} of TotalCount ${firstResponse.TotalCount}`);
    return { ...firstResponse, DataRecord: allRows };
  }
  return firstResponse;
};

// ─── HELPER: LeadRecord[] to DB rows ─────────────────────────────────────────

const mapLeadToRow = (statusType: string, l: LeadRecord): any[] => [
  statusType,
  String(l.Id),
  l.LeadUId ?? '',
  l.LeadId ?? '',
  l.RegNo ?? '',
  l.ProspectNo ?? '',
  l.CustomerName?.trim() ?? '',
  l.CustomerMobileNo ?? '',
  String(l.CompanyId ?? ''),
  l.companyname ?? '',
  l.Vehicle ?? '',
  String(l.VehicleType ?? ''),
  l.LeadTypeName ?? '',
  l.VehicleTypeValue ?? '',
  String(l.StateId ?? ''),
  l.statename ?? '',
  String(l.City ?? ''),
  l.cityname ?? '',
  String(l.Area ?? ''),
  l.areaname ?? '',
  String(l.ClientCityId ?? ''),
  l.Clientcityname ?? '',
  l.Pincode ?? '',
  l.ChassisNo ?? '',
  l.EngineNo ?? '',
  String(l.StatusId ?? ''),
  l.YardName ?? '',
  l.LeadReportId ? String(l.LeadReportId) : '',
  l.ViewUrl ?? '',
  l.DownLoadUrl ?? '',
  l.AppointmentDate ?? '',
  l.AddedByDate ?? '',
  String(l.RetailBillType ?? ''),
  l.RetailFeesAmount ?? 0,
  String(l.RepoBillType ?? ''),
  l.RepoFeesAmount ?? 0,
  String(l.CandoBillType ?? ''),
  l.CandoFeesAmount ?? 0,
  String(l.AssetBillType ?? ''),
  l.ValuatorName ?? '',
  l.AdminRo ?? '',
  l.QcUpdateDate ?? '',
  l.UpdatedByDate ?? '',
  l.LeadRemark ?? '',
  l.PriceUpdateDate ?? '',
  l.CompletedDate ?? '',
];

const STATUS_LEADS_INSERT_SQL = `INSERT OR REPLACE INTO status_leads (
  status_type, id, lead_uid, lead_id, reg_no, prospect_no,
  customer_name, customer_mobile, company_id, company_name,
  vehicle, vehicle_type_id, vehicle_type_name, vehicle_type_value,
  state_id, state_name, city_id, city_name,
  area_id, area_name, client_city_id, client_city_name,
  pincode, chassis_no, engine_no, status_id,
  yard_name, lead_report_id, view_url, download_url,
  appointment_date, added_by_date,
  retail_bill_type, retail_fees_amount,
  repo_bill_type, repo_fees_amount,
  cando_bill_type, cando_fees_amount,
  asset_bill_type, valuator_name, admin_ro, qc_update_date,
  updated_by_date, lead_remark,
  price_update_date, completed_date
) VALUES (
  ?,?,?,?,?,?,
  ?,?,?,?,
  ?,?,?,?,
  ?,?,?,?,
  ?,?,?,?,
  ?,?,?,?,
  ?,?,?,?,
  ?,?,
  ?,?,
  ?,?,
  ?,?,
  ?,?,?,?,
  ?,?,
  ?,?
)`;

// ─── FETCH + SAVE BY STATUS TYPE (Generic) ───────────────────────────────────

// Ye statuses ka matlab abhi kaam baaki hai — inme dikhne par bhi app se bani lead My Tasks me rahegi
const NOT_STARTED_STATUSES: LeadStatusType[] = ['SCLeads', 'ROLeads', 'OutofTatLeads'];

// Status ki purani server rows hatao. Bachao: OFFLINE_ leads, aur app se bani leads jo server ne abhi list me nahi bheji
const clearCachedLeads = (statusType: LeadStatusType) =>
  run(
    `DELETE FROM status_leads WHERE status_type = ? AND id NOT LIKE 'OFFLINE_%'
     AND NOT (status_type = 'AssignedLeads' AND id IN (SELECT lead_id FROM created_leads WHERE released = 0))`,
    [statusType]
  );

export const fetchAndSaveLeadsByStatus = async (
  token: string,
  statusType: LeadStatusType
): Promise<number> => {
  const statusId = Number(LEAD_STATUS_ID_MAP[statusType]);
  console.log(`[LEAD] Fetching for status: ${statusType} (StatusId: ${statusId})`);
  const res = await fetchLeadListStatuswiseApi(token, { StatusId: statusId });
console.log(`Response of ${statusType}: `,res);
  if (!res.DataRecord?.length) {
    // Is status me koi lead nahi — server empty list pe bhi Error "1" + "No Record" bhejta hai.
    // Purane cached leads hatao, warna completed lead "In Progress" me atki rehti hai.
    // Sirf token/login wale error pe cache rakho, taaki offline data na mite.
    const isAuthError = /token|session|unauthori|login|expire/i.test(res.MESSAGE ?? '');
    if (isAuthError) {
      console.warn(`[LEAD] ${statusType}: auth error, keeping cache:`, res.Error, res.MESSAGE);
      return 0;
    }
    await clearCachedLeads(statusType);
    console.log(`[LEAD] ${statusType}: server list empty, cache cleared (${res.Error} ${res.MESSAGE})`);
    return 0;
  }

  if (res.Error !== '0') {
    console.log(`[LEAD] ${statusType}: server error, keeping cache:`, res.Error, res.MESSAGE);
    return 0;
  }

  // Pehle iss statusType ka purana data delete karo (preserve offline created leads)
  await clearCachedLeads(statusType);

  await runBatch(
    STATUS_LEADS_INSERT_SQL,
    res.DataRecord.map(l => mapLeadToRow(statusType, l))
  );

  if (!NOT_STARTED_STATUSES.includes(statusType)) {
    // Server ne lead bhej di — ab server ki list hi final hai
    await runBatch(
      'UPDATE created_leads SET released = 1 WHERE lead_id = ?',
      res.DataRecord.map(l => [String(l.Id)])
    );
  }

  console.log(`[LEAD] ${statusType}: saved ${res.DataRecord.length}`);
  await reconcileOfflineLeads();
  return res.DataRecord.length;
};

// ─── FETCH + SAVE ALL STATUSES (Loop) ────────────────────────────────────────

export const fetchAndSaveAllStatusLeads = async (token: string): Promise<void> => {
  const statusTypes = Object.keys(LEAD_STATUS_ID_MAP) as LeadStatusType[];

  const results = await Promise.allSettled(
    statusTypes.map(st => fetchAndSaveLeadsByStatus(token, st))
  );

  let total = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') total += r.value;
  }
  console.log(`[LEAD] All statuses synced. Total records: ${total}`);
  await reconcileOfflineLeads();
};

// ─── SAVE OFFLINE CREATED LEAD TO LOCAL DB ────────────────────────────────────

export interface SaveOfflineLeadParams {
  payload: any;
  companyName?: string;
  stateName?: string;
  cityName?: string;
  areaName?: string;
  yardName?: string;
  vehicleTypeName?: string;
}

/** "Registration 4WRL46150 Successfull" → "4WRL46150" (na mile toh LeadId hi) */
const getRequestId = (message: string | undefined, serverId: string): string => {
  const match = message?.match(/Registration\s+(\S+)/i)?.[1];
  return match?.endsWith(serverId) ? match : serverId;
};

/** Server response se valid LeadId — nahi mila toh null */
const getServerLeadId = (res: CreateLeadResponse): string | null => {
  const id = String(res.LeadId ?? '');
  return res.ERROR === '0' && /^[1-9]\d*$/.test(id) ? id : null;
};

/**
 * Nayi lead ko My Tasks me dikhao.
 * serverResponse diya (online bani) → asli LeadId; warna OFFLINE_ placeholder, jo sync pe badlega.
 */
export const saveCreatedLead = async (
  params: SaveOfflineLeadParams,
  serverResponse?: CreateLeadResponse
): Promise<string> => {
  const { payload, companyName, stateName, cityName, areaName, yardName, vehicleTypeName } = params;
  const serverId = serverResponse ? getServerLeadId(serverResponse) : null;
  const leadId = serverId ?? `OFFLINE_${Date.now()}`;
  const regNoUpper = (payload.RegNo || '').toUpperCase();
  const prospectUpper = (payload.ProspectNo || '').toUpperCase();
  const custUpper = (payload.CustomerName || '').toUpperCase();
  const vehicleTypeVal = (payload.VehicleTypeValue || payload.Vehicle || '2W').toUpperCase();

  const row = [
    'AssignedLeads',                      // 1. status_type
    leadId,                                // 2. id
    serverId ? getRequestId(serverResponse?.MESSAGE, serverId) : regNoUpper || leadId, // 3. lead_uid
    leadId,                                // 4. lead_id
    regNoUpper,                            // 5. reg_no
    prospectUpper,                         // 6. prospect_no
    custUpper,                             // 7. customer_name
    payload.CustomerMobileNo || '',        // 8. customer_mobile
    String(payload.CompanyId || ''),       // 9. company_id
    companyName || '',                     // 10. company_name
    (payload.Vehicle || '').toUpperCase(), // 11. vehicle
    String(payload.VehicleType || ''),     // 12. vehicle_type_id
    vehicleTypeName || '',                 // 13. vehicle_type_name
    vehicleTypeVal,                        // 14. vehicle_type_value ("2W", "3W", etc.)
    String(payload.StateId || ''),         // 15. state_id
    stateName || '',                       // 16. state_name
    String(payload.City || ''),            // 17. city_id
    cityName || '',                        // 18. city_name
    String(payload.Area || ''),            // 19. area_id
    areaName || '',                        // 20. area_name
    String(payload.ClientCityId || ''),    // 21. client_city_id
    cityName || '',                        // 22. client_city_name
    payload.Pincode || '',                 // 23. pincode
    (payload.ChassisNo || '').toUpperCase(),// 24. chassis_no
    (payload.EngineNo || '').toUpperCase(), // 25. engine_no
    '1',                                   // 26. status_id
    yardName || '',                        // 27. yard_name
    '', '', '',                            // 28, 29, 30: report_id, view_url, download_url
    '',                                    // 31. appointment_date
    new Date().toISOString(),              // 32. added_by_date
    '', 0, '', 0, '', 0, '',               // 33-39: billing
    '', '', '', '', '', '', ''             // 40-46: remarks, dates
  ];

  if (serverId) await markLeadCreated(serverId);
  await run(STATUS_LEADS_INSERT_SQL, row);
  if (!serverId) await incrementOfflineAssignedLeadCount();
  console.log(`[LEAD] 💾 Saved created lead locally to status_leads: ${leadId} (${regNoUpper})`);
  return leadId;
};

// ─── HELPER: NORMALIZE REG NO FOR ROBUST MATCHING ────────────────────────────

const normalizeRegNo = (str?: string | null): string => {
  if (!str) return '';
  return str.replace(/[^A-Z0-9]/gi, '').toUpperCase();
};

// ─── RECONCILE OFFLINE LEADS AFTER SERVER SYNC ────────────────────────────────

export const reconcileOfflineLeads = async (): Promise<void> => {
  try {
    // 1. Discover ALL offline lead IDs from image_captures, pending_vehicle_details, AND status_leads
    const imgLeadIds = await select<{ lead_id: string }>(
      "SELECT DISTINCT lead_id FROM image_captures WHERE lead_id LIKE 'OFFLINE_%'"
    );
    const vdLeadIds = await select<{ lead_id: string }>(
      "SELECT DISTINCT lead_id FROM pending_vehicle_details WHERE lead_id LIKE 'OFFLINE_%'"
    );
    const statusLeadIds = await select<{ id: string }>(
      "SELECT DISTINCT id FROM status_leads WHERE id LIKE 'OFFLINE_%'"
    );

    const allOfflineIds = Array.from(
      new Set([
        ...imgLeadIds.map(r => r.lead_id),
        ...vdLeadIds.map(r => r.lead_id),
        ...statusLeadIds.map(r => r.id),
      ])
    ).filter(Boolean);

    if (!allOfflineIds.length) return;

    console.log(`[RECONCILE] 🔍 Found ${allOfflineIds.length} offline lead ID(s) to reconcile:`, allOfflineIds);

    // 2. Jo leads abhi server pe bani hi nahi, unhe match mat karo —
    //    warna usi gaadi ki koi purani lead mil jayegi aur photos galat lead pe chali jayengi
    const pendingRows = await select<{ payload: string; offline_id: string | null }>(
      'SELECT payload, offline_id FROM pending_leads'
    );
    const notCreatedIds = new Set(pendingRows.map(p => p.offline_id).filter(Boolean));
    const notCreatedRegNos = new Set<string>();
    for (const p of pendingRows) {
      if (p.offline_id) continue;
      try {
        notCreatedRegNos.add(normalizeRegNo(JSON.parse(p.payload)?.RegNo));
      } catch {}
    }

    // 3. Sirf wahi server leads jin par kaam shuru nahi hua (completed/QC wali purani leads nahi), newest pehle
    const serverLeads = await select<{ id: string; reg_no: string; lead_uid: string }>(
      `SELECT id, reg_no, lead_uid FROM status_leads
       WHERE status_type IN ('AssignedLeads', 'ReassignedLeads', 'SCLeads', 'ROLeads')
         AND id NOT LIKE 'OFFLINE_%' AND reg_no IS NOT NULL AND reg_no != ''
       ORDER BY CAST(id AS INTEGER) DESC`
    );

    // 4. Reconcile each offline ID
    for (const offId of allOfflineIds) {
      // Asli id pehle se pata hai (swap ke beech me save hui photo)
      const knownId = await resolveLeadId(offId);
      if (!isOfflineLeadId(knownId)) {
        await replaceOfflineLeadId(offId, knownId, knownId);
        continue;
      }

      if (notCreatedIds.has(offId)) continue;

      const statusMatch = await select<{ reg_no: string }>(
        "SELECT reg_no FROM status_leads WHERE id = ? LIMIT 1",
        [offId]
      );
      const cleanRegNo = normalizeRegNo(statusMatch[0]?.reg_no);
      if (!cleanRegNo || notCreatedRegNos.has(cleanRegNo)) continue;

      const serverMatch = serverLeads.find(s => normalizeRegNo(s.reg_no) === cleanRegNo);
      if (serverMatch) {
        console.log(`[RECONCILE] 🔄 ${offId} -> ${serverMatch.id} (RegNo: ${serverMatch.reg_no})`);
        await replaceOfflineLeadId(offId, serverMatch.id, serverMatch.lead_uid || serverMatch.id);
      } else {
        console.warn(`[RECONCILE] ⚠️ No server match for ${offId} (RegNo: ${cleanRegNo})`);
      }
    }
  } catch (e) {
    console.error('[RECONCILE] reconcileOfflineLeads failed:', e);
  }
};

/** Purani pending leads me offline_id save nahi hota tha — unke liye reg no se dhoondo */
const findOfflineIdByRegNo = async (regNo?: string): Promise<string | null> => {
  const clean = normalizeRegNo(regNo);
  if (!clean) return null;
  const rows = await select<{ id: string; reg_no: string }>(
    "SELECT id, reg_no FROM status_leads WHERE id LIKE 'OFFLINE_%' ORDER BY id DESC"
  );
  return rows.find(r => normalizeRegNo(r.reg_no) === clean)?.id ?? null;
};

// ─── SYNC PENDING OFFLINE CREATED LEADS TO SERVER ────────────────────────────

export const syncPendingLeads = async (token: string): Promise<{ synced: number; failed: number }> => {
  let synced = 0;
  let failed = 0;

  try {
    const pendingLeads = await select<{ id: number; payload: string; retry_count: number; offline_id: string | null }>(
      "SELECT * FROM pending_leads WHERE status = 'pending' AND retry_count < 9 ORDER BY created_at ASC"
    );

    if (!pendingLeads.length) {
      await reconcileOfflineLeads();
      return { synced: 0, failed: 0 };
    }

    console.log(`[LEAD] 🔄 Processing ${pendingLeads.length} pending offline leads...`);

    for (const item of pendingLeads) {
      try {
        const payload = JSON.parse(item.payload);
        console.log(`[LEAD] Submitting offline lead #${item.id}:`, payload.RegNo);
        const res = await submitCreateLeadApi(token, payload);

        const isSuccess = res.ERROR === '0' ||
          res.MESSAGE?.toLowerCase().includes('already') ||
          res.MESSAGE?.toLowerCase().includes('exist');

        const serverId = getServerLeadId(res);

        if (isSuccess) {
          await run("UPDATE pending_leads SET status = 'synced', last_tried_at = CURRENT_TIMESTAMP WHERE id = ?", [item.id]);
          synced++;
          console.log(`[LEAD] ✅ Synced offline lead #${item.id} (${payload.RegNo})`, serverId ? `-> Server ID ${serverId}` : '');

          if (serverId) {
            const offlineId = item.offline_id ?? (await findOfflineIdByRegNo(payload.RegNo));
            if (offlineId) {
              // 'synced' mark ho chuka hai — yahan error aaye toh lead dobara create nahi honi chahiye
              await replaceOfflineLeadId(offlineId, serverId, getRequestId(res.MESSAGE, serverId))
                .catch(e => console.error(`[LEAD] ID swap failed ${offlineId} -> ${serverId}:`, e));
            }
          }
        } else {
          await run("UPDATE pending_leads SET retry_count = retry_count + 1, last_tried_at = CURRENT_TIMESTAMP, last_error = ? WHERE id = ?", [res.MESSAGE ?? 'Server error', item.id]);
          failed++;
          console.warn(`[LEAD] ⚠️ Server rejected offline lead #${item.id}:`, res.MESSAGE);
        }
      } catch (e: any) {
        await run("UPDATE pending_leads SET retry_count = retry_count + 1, last_tried_at = CURRENT_TIMESTAMP, last_error = ? WHERE id = ?", [e?.message ?? 'Network error', item.id]);
        failed++;
        console.error(`[LEAD] ❌ Sync error for offline lead #${item.id}:`, e);
      }
    }

    // Delete synced pending leads
    await run("DELETE FROM pending_leads WHERE status = 'synced'");

    // Fetch fresh server assigned leads to populate status_leads and reconcile
    console.log('[LEAD] 🔄 Fetching server assigned leads to obtain real server IDs...');
    await fetchAndSaveLeadsByStatus(token, 'AssignedLeads');
    await reconcileOfflineLeads();
  } catch (e) {
    console.error('[LEAD] syncPendingLeads failed:', e);
  }

  return { synced, failed };
};


// ─── DB GET ──────────────────────────────────────────────────────────────────

/** status_leads table se data — statusType ke basis par */
export const getLeadsByStatus = async (statusType: LeadStatusType): Promise<any[]> => {
  return select(
    'SELECT * FROM status_leads WHERE status_type = ? ORDER BY added_by_date DESC',
    [statusType]
  );
};

/** Kai status ki leads ek saath (Leads In Progress ke liye) */
export const getLeadsByStatuses = async (statusTypes: LeadStatusType[]): Promise<any[]> => {
  if (!statusTypes.length) return [];
  const placeholders = statusTypes.map(() => '?').join(',');
  return select(
    `SELECT * FROM status_leads WHERE status_type IN (${placeholders}) ORDER BY added_by_date DESC`,
    statusTypes
  );
};

/** Har status me kitni leads saved hain — card ke numbers (list ki length ke barabar) */
export const getLeadCountsByStatus = async (
  statusTypes: LeadStatusType[]
): Promise<Record<string, number>> => {
  const counts: Record<string, number> = Object.fromEntries(statusTypes.map(t => [t, 0]));
  if (!statusTypes.length) return counts;
  const placeholders = statusTypes.map(() => '?').join(',');
  const rows = await select<{ status_type: string; total: number }>(
    `SELECT status_type, COUNT(*) AS total FROM status_leads WHERE status_type IN (${placeholders}) GROUP BY status_type`,
    statusTypes
  );
  for (const r of rows) counts[r.status_type] = Number(r.total) || 0;
  return counts;
};

// ─── PENDING LEADS RESET ──────────────────────────────────────────────────────

/**
 * Stuck pending leads reset karo — app startup pe call hoga
 * retry_count >= 15 wale leads ko reset karo (1 hour baad)
 */
export const resetStuckPendingLeads = async (): Promise<void> => {
  const stuck = await select<{ id: number; last_error: string | null }>(
    "SELECT id, last_error FROM pending_leads WHERE status = 'pending' AND retry_count >= 15"
  );
  if (!stuck.length) return;
  console.log(`[LEAD] Resetting ${stuck.length} stuck pending leads (retry_count >= 15)`);
  await run(
    "UPDATE pending_leads SET retry_count = 0 WHERE status = 'pending' AND retry_count >= 5",
    []
  );
};
