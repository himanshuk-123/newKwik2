# KwikCheck App — API Response Fields

Every API the app calls, with the fields its response contains.

- **Base URL:** `https://inspection.kwikcheck.in/App/webservice/<Endpoint>`
- **Method:** `POST` for all
- **Headers:** `Content-Type: application/json`, `TokenID: <token>` (all except Login), `version: 6`
- **Source:** response types in the app code (`src/services/types.ts`, `src/services/VehicleDetailService.ts` and others),
  checked against real responses where available (Postman and data saved on a phone, Dec 2026).

**Legend — "App uses":** ✅ the app reads/saves this field · — sent by the server but not used by the app

> ⚠️ **Field-name casing is not consistent across the server.** The same API can return `companyname` for one user
> and `CompanyName` for another (see 7. LeadListStatuswise). Success flags also differ per API:
> some use `Error`, others `ERROR` or `ERRORCODE`. Keep each API's exact spelling when rebuilding the backend.

---

## 1. Login

`POST /Login` — no token needed.
Request: `UserName`, `Pass`, `IMEI`, `Version`, `IP`, `Location`

| Field | Type | Example | App uses |
|---|---|---|---|
| ERROR | string | `"0"` = success | ✅ |
| STATUSCODE | string | `"1"` | ✅ |
| MESSAGE | string | `"SUCCESS"` | ✅ (shown on failure) |
| TOKENID | string | GUID | ✅ saved |
| ExpireDate | string \| null | `2027-01-08 18:55:47` | ✅ saved |
| USERID | string | `"1"` | ✅ saved |
| LoginUserId | string | login user name | ✅ saved |
| MOBILENUMBER | string | | ✅ saved |
| EMAIL | string | | ✅ saved |
| SHOPNAME | string | `Super Admin` | ✅ saved |
| RoleId | number | `3` | ✅ saved |
| RoleName | string | `Internal` | ✅ saved |
| SubRoleId | number | `19` | ✅ saved |
| SubRoleName | string | | ✅ saved |
| OTPCheck | string | `True` | ✅ saved |
| ProfileImage | string | path | ✅ |
| PopStatus | number | | — |
| PackageName | string | | — |
| Amount | number | | — |
| MenuList | any | | — |
| Version | string \| null | | — |
| IP | string | | — |
| Location | string \| null | | — |

## 2. RefreshToken

`POST /RefreshToken` — request: `tokenid`, `Version: 1`
**Same response fields as Login.** The app uses `ERROR`, `STATUSCODE`, `MESSAGE`, `TOKENID`, `ExpireDate`.

## 3. ChangePass

`POST /ChangePass` — request: `Password`, `oldPassword`

| Field | Type | App uses |
|---|---|---|
| Error | string | ✅ |
| MESSAGE | string | ✅ |

## 4. AppDashboard

`POST /AppDashboard` — request: `version: "6"`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]` (one row), `DataDetails`, `TotalCount`

| DataRecord field | Type | Shown as |
|---|---|---|
| Name | string | User name (top of dashboard) |
| Openlead | number | — |
| ROlead | number | — |
| Assignedlead | number | **Assigned** tile |
| ReAssigned | number | — |
| RoConfirmation | number | part of **Progress** tile |
| QC | number | part of **Progress** tile |
| QCHold | number | part of **Progress** tile |
| Pricing | number | part of **Progress** tile |
| CompletedLeads | number | **Completed** tile |
| OutofTATLeads | number | saved |
| DuplicateLeads | number | saved |
| PaymentRequest | number | saved |
| RejectedLeads | number | saved |
| SCLeads | number | saved |

## 5. AppLeadDaybook

`POST /AppLeadDaybook` — request: `{}`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`

| DataRecord field | Type | Shown as |
|---|---|---|
| Today | number | Completed Lead screen — Today |
| thismonth | number | This month |
| lastmonth | number | Last month |

## 6. ClientCompanyList (Client Name dropdown)

`POST /ClientCompanyList` — request: `Version: "6"`, `TypeName: "Lead"`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`

| DataRecord field | Type | App uses |
|---|---|---|
| id | number | ✅ client ID |
| name | string | ✅ client name |
| TypeName | string | ✅ |
| StateName | string | ✅ |
| CityName | string | ✅ |
| Status | string | ✅ |
| CompanyTypeId | number | — |
| Addresss | string | — (server spelling, three "s") |
| Pincode | string | — |

## 7. LeadListStatuswise (all lead lists)

`POST /LeadListStatuswise` — request: `Version: "6"`, `StatusId: <n>`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`
Status IDs: 1 SC · 2 RO · 3 Assigned · 4 Reassigned · 5 RO Confirmation · 6 QC · 7 QC Hold · 8 Pricing · 9 Completed · 10 Out of TAT · 11 Duplicate · 13 Rejected
Empty list: server returns `Error: "1"` with a "No Record" message.

| DataRecord field | Type | App uses |
|---|---|---|
| Id | number | ✅ lead ID (sent back as `LeadId` to other APIs) |
| LeadUId | string | ✅ Request ID shown on cards, e.g. `4WRL41677` |
| LeadId | string | ✅ report key, e.g. `2Rdfl1)Fcr` |
| RegNo | string | ✅ |
| ProspectNo | string | ✅ |
| CustomerName | string | ✅ |
| CustomerMobileNo | string | ✅ |
| CompanyId | number | ✅ |
| Vehicle | string | ✅ |
| VehicleType | number | ✅ |
| VehicleTypeValue | string | ✅ `2W` / `3W` / `4W` / `CV` / `FE` / `CE` |
| vehicleCategoryId | number | — |
| LeadTypeName | string | ✅ `Retail` / `Repo` / `Cando` / `Asset` / `KAST`… |
| StateId | number | ✅ |
| City | number | ✅ city ID |
| Area | number | ✅ area ID |
| ClientCityId | number | ✅ |
| Pincode | string | ✅ |
| ChassisNo | string | ✅ |
| EngineNo | string | ✅ |
| StatusId | number | ✅ |
| YardName | string \| null | ✅ |
| LeadReportId | number \| null | ✅ |
| ViewUrl | string | ✅ report page link |
| DownLoadUrl | string | ✅ report PDF link |
| AppointmentDate | string \| null | ✅ |
| AddedByDate | string | ✅ |
| UpdatedByDate | string \| null | ✅ |
| LeadRemark | string | ✅ |
| PriceUpdateDate | string \| null | ✅ |
| CompletedDate | string \| null | ✅ |
| RetailBillType / RetailFeesAmount | number | ✅ cash collection |
| RepoBillType / RepoFeesAmount | number | ✅ cash collection |
| CandoBillType / CandoFeesAmount | number | ✅ cash collection |
| AssetBillType / AssetFeesAmount | number | ✅ (AssetFeesAmount not always sent) |
| RcStatus | number | — |
| ManufactureDate | string | — |
| ExecutiveName | string \| null | — |
| ExecutiveMobile | string \| null | — |
| ExecutiveReportEmailId | string | — |
| AddedById | number | — |
| UpdatedById | number \| null | — |
| PaymentStatus | string \| null | — |
| ValuatorId | number | — |
| ValuatorName | string | — |
| VehicleTypeRemarkId | number | — |
| VehicleTypeRoleId | number | — |
| AdminRo | string | — |
| QcUpdateDate | string \| null | — |
| AppointmentRemark | string \| null | — |
| PdfLink | string \| null | — |
| **Name fields — two spellings seen:** | | |
| `companyname` **or** `CompanyName` | string | ✅ Client on card (app reads lowercase only) |
| `statename` **or** `StateName` | string | ✅ (app reads lowercase only) |
| `cityname` **or** `CityName` | string | ✅ Location on card (app reads lowercase only) |
| `areaname` **or** `AreaName` | string \| null | ✅ (app reads lowercase only) |
| `Clientcityname` | string | ✅ (missing in the capitalised format) |

## 8. CompanyVehicleList (Vehicle Type dropdown)

`POST /CompanyVehicleList?companyId=<id>` — request: `{}`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`

| DataRecord field | Type | App uses |
|---|---|---|
| id | number | ✅ vehicle type ID |
| name | string | ✅ e.g. `Retail`, `Repo` |
| name1 | string | ✅ allowed categories, e.g. `2W,3W` |

## 9. YardList (Yard dropdown)

`POST /YardList` — request: `Version: "6"`, `StateId`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`

| DataRecord field | Type | App uses |
|---|---|---|
| id | number | ✅ |
| name | string | ✅ |
| StateId | number | ✅ |
| CityId | number | ✅ |
| statename | string | ✅ (lowercase here) |
| cityname | string | ✅ (lowercase here) |
| Status | string | ✅ |
| ContactPersonName | string | — |
| ContactNumber | string | — |
| Address | string | — |
| AreaId | number | — |
| AreaName | string \| null | — |
| PinCode | string \| null | — |
| Latitude / Longitude | string \| null | — |

## 10. CityAreaList (Area dropdown)

`POST /CityAreaList?CityId=<id>` — request: `{}`
Wrapper: `Error`, `Status`, `MESSAGE`, `DataRecord[]`, `DataDetails`, `TotalCount`

| DataRecord field | Type | App uses |
|---|---|---|
| id | number | ✅ |
| name | string | ✅ |
| pincode | string | ✅ |
| cityname | string | ✅ |

## 11. CreateLead

`POST /CreateLead` — request: see Postman collection (`4. Create Lead`)

| Field | Type | App uses |
|---|---|---|
| ERROR | string | ✅ |
| MESSAGE | string | ✅ shown to user |

## 12. LeadAppointmentDate

`POST /LeadAppointmentDate` — request: `LeadId`, `AppointmentDate`

| Field | Type | App uses |
|---|---|---|
| ERROR | string | ✅ |
| MESSAGE | string | ✅ |

## 13. AppStepList (Valuation photo checklist)

`POST /AppStepList` — request: `Version: "6"`, `LeadId`, `StepName: ""`, `DropDownName: ""`
Wrapper: `ERROR`, `MESSAGE`, **`DataList[]`** (not DataRecord)

| DataList field | Type | Meaning |
|---|---|---|
| Id | number | step ID |
| Name | string | card name, e.g. `Odmeter Reading` |
| VehicleType | string | `2W` / `4W` … |
| Images | boolean | `true` = photo card, `false` = Information Record question |
| Display | number | order |
| Questions | string \| null | `~`-separated questions |
| Answer | string \| null | `/`-separated options, e.g. `Good/Average/Bad` |
| Appcolumn | string \| null | server field the photo/answer is saved to |

## 14. DropDownListType (Fuel / Vehicle mode / Colour)

`POST /DropDownListType` — request: `Version: "2"`, `DropDownName` (`FuelType` / `VehicleTypeMode` / `ColorsType`), `category`
Wrapper: `ERROR`, `MESSAGE`, **`DataList[]`**

| DataList field | Type | App uses |
|---|---|---|
| id | number | ✅ |
| name | string | ✅ |
| category | string | ✅ (VehicleTypeMode only) |

## 15. CarMMV (Make / Model / Variant)

`POST /CarMMV` — request: `Version: "2"`, `LeadId`, `Year`, `Make`, `Model`, `Variant`, `ActionType` (`YEAR` → makes, `Make` → models, `Model` → variants)
Wrapper: `ERROR`, `MESSAGE`, `DataRecord[]` **or** `DataList[]` (app accepts either)

| Row field | Type | App uses |
|---|---|---|
| name | string | ✅ make / model / variant name |

## 16. LeadReportRcVahan (Fetch RC details)

`POST /LeadReportRcVahan` — request: `LeadReportDataId: 1`, `LeadId`
Wrapper: `ERROR`, `MESSAGE`, **`RCVahan[]`**

| RCVahan field | Type | Fills |
|---|---|---|
| OwnerName | string | Customer / owner name |
| Manufacturedate | string | Year of manufacture |
| chassinumber | string | Chassis number |
| Enginenumber | string | Engine number |
| RCOwnerSR | string | Owner serial |
| color | string | Colour |
| VehicleModel | string | — (received, not used) |

## 17. LeadReportDataCreateedit (submit Vehicle Details / answers)

`POST /LeadReportDataCreateedit` — request: `Version: "2"` + form fields

| Field | Type | App uses |
|---|---|---|
| ERROR | string | ✅ `"0"` = saved |
| MESSAGE | string | ✅ logged |

## 18. DocumentUploadOtherImage (photo upload)

`POST /DocumentUploadOtherImage` — **multipart/form-data**: `LeadId`, `TokenID`, `Version: 2`, `Latitude`, `Longitude`, `Timestamp`, `<Appcolumn>` (file)

| Field | Type | App uses |
|---|---|---|
| ERRORCODE / ERROR / Error | string | ✅ any of these; `"0"` = success |
| STATUS | string | ✅ `"0"` or `"1"` both accepted |
| IMAGEPATH | string | ✅ saved file path (sometimes missing) |
| MESSAGE / Message | string | ✅ logged |
| HTTPCODE | number | — |

## 19. DocumentUploadVideo (video upload)

`POST /DocumentUploadVideo` — **multipart/form-data**: `LeadId`, `TokenID`, `Version: 2`, `Timestamp`, `Video1` (mp4 file)
Same response fields as 18. **`IMAGEPATH` is required** — without it the app treats the upload as failed.

## 20. DocumentUploadProfileImage (profile photo)

`POST /DocumentUploadProfileImage` — request: `Version: "2"`, `ProfileImage` (base64)

| Field | Type | App uses |
|---|---|---|
| Error | string | ✅ |
| MESSAGE | string | ✅ |
| ProfileImage / PROFILEIMAGE / ImagePath | string | ✅ any of these — new photo path |
