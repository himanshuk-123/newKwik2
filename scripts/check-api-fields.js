#!/usr/bin/env node
/**
 * check-api-fields.js — Backend ke naye responses me app ke field names match karte hain ya nahi
 *
 * App field names case-sensitive padhta hai: "CompanyName" aur "companyname" alag hain.
 * Ye script har saved response me wo fields dhundta hai jo app padhta hai, aur batata hai:
 *   ✅ match · ⚠️ field hai par case alag hai · ❌ field hi nahi hai
 *
 * Usage:
 *   1. Postman se har API ka response JSON file me save karo, file name = endpoint:
 *        api-responses/Login.json
 *        api-responses/LeadListStatuswise_3.json   (suffix "_kuchbhi" chalega)
 *   2. node scripts/check-api-fields.js api-responses
 */

const fs = require('fs');
const path = require('path');

// critical = mismatch pe feature kaam karna band (login fail, list khaali, upload fail)
// display  = mismatch pe sirf screen pe blank / galat value
// anyOf    = inme se koi ek spelling hona kaafi hai (app sab check karta hai)
const C = 'critical';
const D = 'display';

const LOGIN_FIELDS = {
  ERROR: C, STATUSCODE: C, MESSAGE: D, TOKENID: C, USERID: C, ExpireDate: D,
  LoginUserId: D, MOBILENUMBER: D, EMAIL: D, SHOPNAME: D,
  RoleId: D, RoleName: D, SubRoleId: D, SubRoleName: D, OTPCheck: D,
};

const SPEC = {
  Login: { top: LOGIN_FIELDS },
  RefreshToken: { top: { ERROR: C, STATUSCODE: C, MESSAGE: D, TOKENID: C, ExpireDate: C } },
  ChangePass: { top: { Error: C, MESSAGE: C } },
  AppDashboard: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: {
      Name: D, Openlead: D, ROlead: D, Assignedlead: D, ReAssigned: D, RoConfirmation: D,
      QC: D, QCHold: D, Pricing: D, CompletedLeads: D, OutofTATLeads: D, DuplicateLeads: D,
      PaymentRequest: D, RejectedLeads: D, SCLeads: D,
    },
  },
  AppLeadDaybook: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: { Today: D, thismonth: D, lastmonth: D },
  },
  ClientCompanyList: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: { id: C, name: C, TypeName: D, StateName: D, CityName: D, Status: D },
  },
  CompanyVehicleList: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: { id: C, name: C, name1: C },
  },
  YardList: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: { id: C, name: C, StateId: C, CityId: D, statename: D, cityname: D, Status: D },
  },
  CityAreaList: {
    top: { Error: C, DataRecord: C },
    list: 'DataRecord',
    row: { id: C, name: C, pincode: D, cityname: D },
  },
  LeadListStatuswise: {
    top: { Error: C, MESSAGE: D, DataRecord: C },
    list: 'DataRecord',
    row: {
      Id: C, LeadUId: C, LeadId: C, RegNo: D, ProspectNo: D, CustomerName: D, CustomerMobileNo: D,
      CompanyId: D, companyname: D, Vehicle: D, VehicleType: D, LeadTypeName: C, VehicleTypeValue: C,
      StateId: D, statename: D, City: D, cityname: D, Area: D, areaname: D,
      ClientCityId: D, Clientcityname: D, Pincode: D, ChassisNo: D, EngineNo: D, StatusId: D,
      YardName: D, LeadReportId: D, ViewUrl: D, DownLoadUrl: D, AppointmentDate: D, AddedByDate: D,
      UpdatedByDate: D, LeadRemark: D, PriceUpdateDate: D, CompletedDate: D,
      RetailBillType: D, RetailFeesAmount: D, RepoBillType: D, RepoFeesAmount: D,
      CandoBillType: D, CandoFeesAmount: D, AssetBillType: D,
    },
  },
  CreateLead: { top: { ERROR: C, MESSAGE: D } },
  LeadAppointmentDate: { top: { ERROR: D, MESSAGE: D } },
  AppStepList: {
    top: { ERROR: C, DataList: C },
    list: 'DataList',
    row: { Name: C, VehicleType: C, Images: C, Questions: D, Answer: D, Appcolumn: C },
  },
  DropDownListType: {
    top: { ERROR: C, DataList: C },
    list: 'DataList',
    row: { id: D, name: C },
  },
  CarMMV: {
    top: { ERROR: C },
    anyOf: [['DataRecord', 'DataList']],
    list: ['DataRecord', 'DataList'],
    row: { name: C },
  },
  LeadReportRcVahan: {
    top: { ERROR: C, MESSAGE: D, RCVahan: C },
    list: 'RCVahan',
    row: { OwnerName: D, Manufacturedate: D, chassinumber: D, Enginenumber: D, RCOwnerSR: D, color: D },
  },
  LeadReportDataCreateedit: { top: { ERROR: C, MESSAGE: D } },
  DocumentUploadOtherImage: {
    top: { STATUS: D, IMAGEPATH: D },
    anyOf: [['ERRORCODE', 'ERROR', 'Error', 'error'], ['MESSAGE', 'Message']],
  },
  DocumentUploadVideo: {
    top: { IMAGEPATH: C },
    anyOf: [['ERRORCODE', 'ERROR', 'Error', 'error']],
  },
  DocumentUploadProfileImage: {
    top: { Error: C, MESSAGE: D },
    anyOf: [['ProfileImage', 'PROFILEIMAGE', 'ImagePath']],
  },
};

// ─── helpers ─────────────────────────────────────────────────────────────────

const findKey = (keys, wanted) => {
  if (keys.includes(wanted)) return { status: 'ok', actual: wanted };
  const other = keys.find(k => k.toLowerCase() === wanted.toLowerCase());
  return other ? { status: 'case', actual: other } : { status: 'missing' };
};

const checkFields = (keys, fields, where, out) => {
  for (const [field, severity] of Object.entries(fields)) {
    out.push({ where, field, severity, ...findKey(keys, field) });
  }
};

const checkAnyOf = (keys, groups, out) => {
  for (const group of groups) {
    const exact = group.find(f => keys.includes(f));
    if (exact) {
      out.push({ where: 'response', field: group.join(' | '), severity: C, status: 'ok', actual: exact });
      continue;
    }
    const caseHit = group.map(f => findKey(keys, f)).find(r => r.status === 'case');
    out.push({
      where: 'response', field: group.join(' | '), severity: C,
      status: caseHit ? 'case' : 'missing', actual: caseHit?.actual,
    });
  }
};

const endpointFromFile = file => path.basename(file, '.json').split(/[_.\s]/)[0];

const checkFile = file => {
  const endpoint = endpointFromFile(file);
  const spec = SPEC[endpoint] ?? SPEC[Object.keys(SPEC).find(k => k.toLowerCase() === endpoint.toLowerCase())];
  if (!spec) return { file, endpoint, error: `unknown endpoint "${endpoint}" — rename the file to an endpoint name` };

  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    return { file, endpoint, error: `not valid JSON: ${e.message}` };
  }

  const results = [];
  const topKeys = Object.keys(json ?? {});
  checkFields(topKeys, spec.top ?? {}, 'response', results);
  if (spec.anyOf) checkAnyOf(topKeys, spec.anyOf, results);

  let note = '';
  if (spec.row) {
    const listNames = Array.isArray(spec.list) ? spec.list : [spec.list];
    const listKey = listNames
      .map(n => findKey(topKeys, n))
      .find(r => r.status !== 'missing')?.actual;
    const rows = Array.isArray(json?.[listKey]) ? json[listKey].filter(r => r && typeof r === 'object') : [];
    if (!rows.length) {
      note = `no rows in ${listNames.join('/')} — save a response that has data to check row fields`;
    } else {
      // Saare rows ki keys — kuch rows me optional fields nahi hote
      const rowKeys = [...new Set(rows.flatMap(r => Object.keys(r)))];
      checkFields(rowKeys, spec.row, `${listKey}[]`, results);
      note = `${rows.length} row(s) checked`;
    }
  }
  return { file, endpoint, results, note };
};

// ─── report ──────────────────────────────────────────────────────────────────

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.log('Usage: node scripts/check-api-fields.js <folder with saved responses>');
  console.log('Endpoints: ' + Object.keys(SPEC).join(', '));
  process.exit(1);
}

const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.json')).map(f => path.join(dir, f));
let problems = 0;
const seen = new Set();

for (const file of files) {
  const r = checkFile(file);
  console.log(`\n━━ ${path.basename(file)}  →  ${r.endpoint}`);
  if (r.error) {
    console.log(`   ❗ ${r.error}`);
    problems++;
    continue;
  }
  seen.add(SPEC[r.endpoint] ? r.endpoint : r.endpoint.toLowerCase());
  const bad = r.results.filter(x => x.status !== 'ok');
  for (const x of bad) {
    const tag = x.severity === C ? 'CRITICAL' : 'display ';
    if (x.status === 'case') {
      console.log(`   ⚠️  ${tag}  ${x.where}.${x.field}  — server sends "${x.actual}" (different case)`);
    } else {
      console.log(`   ❌ ${tag}  ${x.where}.${x.field}  — not in response`);
    }
  }
  const ok = r.results.length - bad.length;
  console.log(`   ✅ ${ok}/${r.results.length} fields match${r.note ? `  (${r.note})` : ''}`);
  problems += bad.length;
}

const notChecked = Object.keys(SPEC).filter(k => ![...seen].some(s => s.toLowerCase() === k.toLowerCase()));
if (notChecked.length) console.log(`\nNot checked (no file saved): ${notChecked.join(', ')}`);
console.log(problems ? `\n${problems} problem(s) found.` : '\nAll checked fields match. ✅');
process.exit(problems ? 1 : 0);
