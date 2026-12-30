import type { LookupType } from "@/lib/api-service"
import { driverValidUptoLabel, normalizeDriverValidUptoField } from "@/lib/dropdown-masters"

export interface RefCsvLookups {
  allStates: Array<{ id: string; name: string; gst_code?: string; short_name?: string }>
  allDistricts: Array<{ id: string; name: string; state_id: string; state_name?: string }>
  allSubDistricts: Array<{ id: string; name: string; district_id: string }>
  allCities: Array<{ id: string; name: string; state_id?: string; district_id?: string; sub_district_id?: string }>
  allPosts: Array<{ id: string; name: string; state_id?: string; district_id?: string; sub_district_id?: string; city_id?: string }>
  stateNameById: Record<string, string>
  districtMapById: Record<string, { id: string; name: string; state_id: string; state_name: string }>
}

export interface ParsedRefCsvRow {
  index: number
  cells: string[]
  payload: Record<string, any>
  displayName: string
  isValid: boolean
  errors: string[]
}

export interface RefCsvConfig {
  headers: string[]
  sampleRow: string[]
  toExportRow: (item: any, lookups: RefCsvLookups) => string[]
  parseRow: (
    rowMap: Record<string, string>,
    index: number,
    lookups: RefCsvLookups,
    existingRecords: any[],
    seenKeys: Set<string>
  ) => ParsedRefCsvRow
}

const norm = (v: any) => String(v ?? "").trim().toLowerCase()
const clean = (v: any) => String(v ?? "").trim()

export function normalizeStatus(raw: string): "Active" | "Inactive" | null {
  const s = norm(raw)
  if (!s || s === "active") return "Active"
  if (s === "inactive") return "Inactive"
  return null
}

function resolveByName<T extends { id: string; name: string }>(list: T[], rawName: string): T | undefined {
  const n = norm(rawName)
  if (!n) return undefined
  return list.find((item) => norm(item.name) === n)
}

function puccLabel(v: any): "Applicable" | "Not Applicable" {
  if (v === false || v === "false" || v === 0 || v === "Not Applicable") return "Not Applicable"
  return "Applicable"
}

export function getRefCsvConfig(category: LookupType): RefCsvConfig {
  switch (category) {
    case "state":
      return {
        headers: ["State Name", "GST State Code", "GST Short Name", "Status"],
        sampleRow: ["Chhattisgarh", "22", "CG", "Active"],
        toExportRow: (i) => [
          clean(i.state_name || i.name),
          clean(i.code || i.gst_state_code || i.state_code),
          clean(i.short_name),
          clean(i.status || "Active"),
        ],
        parseRow: (r, index, _l, existing, seen) => {
          const stateName = clean(r["state name"] || r["name"])
          const stateCode = clean(r["gst state code"] || r["state code"] || r["code"])
          const shortName = clean(r["gst short name"] || r["short name"] || r["short_name"]).toUpperCase()
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!stateName) errors.push("State Name is required")
          if (!stateCode) errors.push("GST State Code is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `state:${norm(stateName)}|${norm(stateCode)}`
          if (stateName && existing.some((x) => norm(x.state_name || x.name) === norm(stateName))) {
            errors.push(`State "${stateName}" already exists`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (stateName) seen.add(dupKey)
          return {
            index,
            cells: [stateName, stateCode, shortName, status || clean(r["status"])],
            displayName: stateName,
            payload: {
              state_name: stateName,
              state_code: stateCode,
              gst_state_code: stateCode,
              short_name: shortName,
              status: status || "Active",
            },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "district":
      return {
        headers: ["District Name", "State Name", "Status"],
        sampleRow: ["Raipur", "Chhattisgarh", "Active"],
        toExportRow: (i, l) => [
          clean(i.district_name || i.name),
          clean(i.state_name || l.stateNameById[String(i.state_id)]),
          clean(i.status || "Active"),
        ],
        parseRow: (r, index, l, existing, seen) => {
          const districtName = clean(r["district name"] || r["name"])
          const stateName = clean(r["state name"] || r["mapped state"] || r["state"])
          const status = normalizeStatus(r["status"])
          const state = resolveByName(l.allStates, stateName)
          const errors: string[] = []
          if (!districtName) errors.push("District Name is required")
          if (!stateName) errors.push("State Name is required")
          else if (!state) errors.push(`State "${stateName}" not found`)
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `district:${norm(districtName)}|${state?.id || ""}`
          if (
            districtName &&
            state &&
            existing.some(
              (x) => norm(x.district_name || x.name) === norm(districtName) && String(x.state_id) === String(state.id)
            )
          ) {
            errors.push(`District "${districtName}" already exists in ${state.name}`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (districtName) seen.add(dupKey)
          return {
            index,
            cells: [districtName, state?.name || stateName, status || clean(r["status"])],
            displayName: districtName,
            payload: {
              district_name: districtName,
              state_id: state ? parseInt(state.id, 10) : null,
              state_name: state?.name || stateName,
              status: status || "Active",
            },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "sub_district":
      return {
        headers: ["Sub-District Name", "District Name", "Status"],
        sampleRow: ["Arang", "Raipur", "Active"],
        toExportRow: (i, l) => [
          clean(i.sub_district_name || i.name),
          clean(i.district_name || l.districtMapById[String(i.district_id)]?.name),
          clean(i.status || "Active"),
        ],
        parseRow: (r, index, l, existing, seen) => {
          const subName = clean(r["sub-district name"] || r["sub district name"] || r["name"])
          const distName = clean(r["district name"] || r["mapped district"] || r["district"])
          const status = normalizeStatus(r["status"])
          const dist = resolveByName(l.allDistricts, distName)
          const errors: string[] = []
          if (!subName) errors.push("Sub-District Name is required")
          if (!distName) errors.push("District Name is required")
          else if (!dist) errors.push(`District "${distName}" not found`)
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `sd:${norm(subName)}|${dist?.id || ""}`
          if (
            subName &&
            dist &&
            existing.some(
              (x) =>
                norm(x.sub_district_name || x.name) === norm(subName) &&
                String(x.district_id) === String(dist.id)
            )
          ) {
            errors.push(`Sub-District "${subName}" already exists in ${dist.name}`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (subName) seen.add(dupKey)
          return {
            index,
            cells: [subName, dist?.name || distName, status || clean(r["status"])],
            displayName: subName,
            payload: {
              sub_district_name: subName,
              district_id: dist ? parseInt(dist.id, 10) : null,
              district_name: dist?.name || distName,
              state_name: dist?.state_name || "",
              status: status || "Active",
            },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "city":
    case "post":
    case "thana": {
      const label = category === "city" ? "City Name" : category === "post" ? "Post Name" : "Thana Name"
      const headers =
        category === "city"
          ? [label, "State", "District", "Sub-District", "Status"]
          : category === "post"
          ? [label, "Postal Code", "State", "District", "Sub-District", "City", "Status"]
          : [label, "State", "District", "Sub-District", "City", "Post", "Status"]
      const sampleRow =
        category === "city"
          ? ["Raipur", "Chhattisgarh", "Raipur", "Raipur", "Active"]
          : category === "post"
          ? ["GPO Raipur", "492001", "Chhattisgarh", "Raipur", "", "Raipur", "Active"]
          : ["Civil Lines Thana", "Chhattisgarh", "Raipur", "", "Raipur", "", "Active"]
      return {
        headers,
        sampleRow,
        toExportRow: (i, l) => {
          const st = clean(i.state_name || l.stateNameById[String(i.state_id)])
          const dist = clean(i.district_name || l.districtMapById[String(i.district_id)]?.name)
          const sd = clean(i.sub_district_name || l.allSubDistricts.find((x) => x.id === String(i.sub_district_id))?.name)
          const city = clean(i.city_name || l.allCities.find((x) => x.id === String(i.city_id))?.name)
          const post = clean(i.post_name || l.allPosts.find((x) => x.id === String(i.post_id))?.name)
          const status = clean(i.status || "Active")
          if (category === "city") return [clean(i.name), st, dist, sd, status]
          if (category === "post") return [clean(i.name), clean(i.code), st, dist, sd, city, status]
          return [clean(i.name), st, dist, sd, city, post, status]
        },
        parseRow: (r, index, l, existing, seen) => {
          const name = clean(r[norm(label)] || r["name"])
          const code = clean(r["postal code"] || r["pin"] || r["pincode"] || r["code"])
          const stName = clean(r["state"] || r["state name"])
          const distName = clean(r["district"] || r["district name"])
          const sdName = clean(r["sub-district"] || r["sub district"] || r["sub-district name"])
          const cityName = clean(r["city"] || r["city name"])
          const postName = clean(r["post"] || r["post name"])
          const status = normalizeStatus(r["status"])

          const state = resolveByName(l.allStates, stName)
          const dist = distName
            ? l.allDistricts.find((d) => norm(d.name) === norm(distName) && (!state || d.state_id === state.id))
            : undefined
          const sd = sdName
            ? l.allSubDistricts.find((s) => norm(s.name) === norm(sdName) && (!dist || s.district_id === dist.id))
            : undefined
          const city = cityName ? resolveByName(l.allCities, cityName) : undefined
          const post = postName ? resolveByName(l.allPosts, postName) : undefined

          const errors: string[] = []
          if (!name) errors.push(`${label} is required`)
          if (!stName) errors.push("State is required")
          else if (!state) errors.push(`State "${stName}" not found`)
          if (distName && !dist) errors.push(`District "${distName}" not found`)
          if (sdName && !sd) errors.push(`Sub-District "${sdName}" not found`)
          if (cityName && !city) errors.push(`City "${cityName}" not found`)
          if (postName && !post) errors.push(`Post "${postName}" not found`)
          if (!status) errors.push("Status must be Active or Inactive")

          const dupKey = `${category}:${norm(name)}|${state?.id || ""}`
          if (name && existing.some((x) => norm(x.name) === norm(name) && (!state || String(x.state_id) === String(state.id)))) {
            errors.push(`${label} "${name}" already exists`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (name) seen.add(dupKey)

          const payload: Record<string, any> = {
            name,
            state_id: state ? parseInt(state.id, 10) : null,
            district_id: dist ? parseInt(dist.id, 10) : null,
            sub_district_id: sd ? parseInt(sd.id, 10) : null,
            state_name: state?.name || stName,
            district_name: dist?.name || "",
            sub_district_name: sd?.name || "",
            status: status || "Active",
          }
          if (category === "post") {
            payload.code = code
            payload.city_id = city ? parseInt(city.id, 10) : null
            payload.city_name = city?.name || ""
          }
          if (category === "thana") {
            payload.city_id = city ? parseInt(city.id, 10) : null
            payload.city_name = city?.name || ""
            payload.post_id = post ? parseInt(post.id, 10) : null
            payload.post_name = post?.name || ""
          }

          const cells =
            category === "city"
              ? [name, state?.name || stName, dist?.name || distName, sd?.name || sdName, status || clean(r["status"])]
              : category === "post"
              ? [name, code, state?.name || stName, dist?.name || distName, sd?.name || sdName, city?.name || cityName, status || clean(r["status"])]
              : [name, state?.name || stName, dist?.name || distName, sd?.name || sdName, city?.name || cityName, post?.name || postName, status || clean(r["status"])]

          return { index, cells, displayName: name, payload, isValid: errors.length === 0, errors }
        },
      }
    }

    case "bank_name":
      return {
        headers: ["Bank Name", "Short Name", "Country", "Status"],
        sampleRow: ["State Bank of India", "SBI", "India", "Active"],
        toExportRow: (i) => [clean(i.name), clean(i.short_name), clean(i.country), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const name = clean(r["bank name"] || r["name"])
          const shortName = clean(r["short name"] || r["short_name"]).toUpperCase()
          const country = clean(r["country"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!name) errors.push("Bank Name is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `bank:${norm(name)}`
          if (name && existing.some((x) => norm(x.name) === norm(name))) errors.push(`Bank "${name}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (name) seen.add(dupKey)
          return {
            index,
            cells: [name, shortName, country, status || clean(r["status"])],
            displayName: name,
            payload: { name, short_name: shortName, country, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "insurance_company":
      return {
        headers: ["Insurance Company Name", "Short Name", "Status"],
        sampleRow: ["The New India Assurance Co. Ltd.", "TNIA", "Active"],
        toExportRow: (i) => [clean(i.name), clean(i.short_name), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const name = clean(r["insurance company name"] || r["name"])
          const shortName = clean(r["short name"] || r["short_name"]).toUpperCase()
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!name) errors.push("Insurance Company Name is required")
          if (!shortName) errors.push("Short Name is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `insurance_company:${norm(name)}`
          if (name && existing.some((x) => norm(x.name) === norm(name))) errors.push(`Insurance Company "${name}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (name) seen.add(dupKey)
          return {
            index,
            cells: [name, shortName, status || clean(r["status"])],
            displayName: name,
            payload: { name, short_name: shortName, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "uqc":
      return {
        headers: ["UQC Code", "Unit Description", "Status"],
        sampleRow: ["KGS", "Kilograms", "Active"],
        toExportRow: (i) => [clean(i.code), clean(i.name), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const code = clean(r["uqc code"] || r["code"]).toUpperCase()
          const name = clean(r["unit description"] || r["unit quantity description"] || r["name"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!code) errors.push("UQC Code is required")
          if (!name) errors.push("Unit Description is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `uqc:${norm(code)}`
          if (code && existing.some((x) => norm(x.code) === norm(code))) errors.push(`UQC Code "${code}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (code) seen.add(dupKey)
          return {
            index,
            cells: [code, name, status || clean(r["status"])],
            displayName: `${code} – ${name}`,
            payload: { code, name, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "gst_rate":
      return {
        headers: ["GST Rate (%)", "Description", "Status"],
        sampleRow: ["5", "GST 5%", "Active"],
        toExportRow: (i) => [clean(i.rate), clean(i.name), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const rawRate = clean(r["gst rate (%)"] || r["gst rate"] || r["rate"]).replace(/%/g, "")
          const rateNum = Number(rawRate)
          const label = clean(r["description"] || r["label"] || r["name"]) || (rawRate ? `GST ${rawRate}%` : "")
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (rawRate === "" || isNaN(rateNum)) errors.push("Numeric GST rate is required")
          else if (rateNum < 0 || rateNum > 100) errors.push("GST rate must be between 0 and 100")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `gst_rate:${rateNum}`
          if (!isNaN(rateNum) && existing.some((x) => Number(x.rate) === rateNum)) {
            errors.push(`GST Rate ${rateNum}% already exists`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (!isNaN(rateNum)) seen.add(dupKey)
          return {
            index,
            cells: [rawRate, label, status || clean(r["status"])],
            displayName: `${rawRate}%`,
            payload: { rate: rateNum, name: label, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "hsn_code":
    case "sac_code": {
      const isHsn = category === "hsn_code"
      const codeHdr = isHsn ? "HSN Code" : "SAC Code"
      const descHdr = isHsn ? "Commodity Description" : "Service Description"
      return {
        headers: [codeHdr, descHdr, "Status"],
        sampleRow: isHsn ? ["15159040", "Refined Rice Bran Oil", "Active"] : ["996511", "Road Transport Services", "Active"],
        toExportRow: (i) => [
          clean(i.code || (isHsn ? i.hsn_code : i.sac_code)),
          clean(i.description || i.name),
          clean(i.status || "Active"),
        ],
        parseRow: (r, index, _l, existing, seen) => {
          const code = clean(r[norm(codeHdr)] || r["code"] || r["8-digit hsn code"] || r["6-digit sac code"])
          const desc = clean(r[norm(descHdr)] || r["description"] || r["name"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!code) errors.push(`${codeHdr} is required`)
          if (!desc) errors.push(`${descHdr} is required`)
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `${category}:${norm(code)}`
          if (code && existing.some((x) => norm(x.code || (isHsn ? x.hsn_code : x.sac_code)) === norm(code))) {
            errors.push(`${codeHdr} "${code}" already exists`)
          } else if (seen.has(dupKey)) {
            errors.push("Duplicate row in file")
          }
          if (code) seen.add(dupKey)
          return {
            index,
            cells: [code, desc, status || clean(r["status"])],
            displayName: `${code} – ${desc}`,
            payload: {
              code,
              [isHsn ? "hsn_code" : "sac_code"]: code,
              name: desc,
              description: desc,
              status: status || "Active",
            },
            isValid: errors.length === 0,
            errors,
          }
        },
      }
    }

    case "vehicle_type":
      return {
        headers: ["Vehicle Type", "Driver Valid Upto Considered", "Description", "Status"],
        sampleRow: ["Truck", "Trans.", "Heavy commercial truck", "Active"],
        toExportRow: (i) => [
          clean(i.name),
          driverValidUptoLabel(i.driver_valid_upto_field ?? i.driverValidUptoField, i.name),
          clean(i.description),
          clean(i.status || "Active"),
        ],
        parseRow: (r, index, _l, existing, seen) => {
          const name = clean(r["vehicle type"] || r["name"])
          const rawValid = clean(r["driver valid upto considered"] || r["driver_valid_upto_field"])
          const validField = /non/i.test(rawValid) ? "non_trans_valid_upto" : normalizeDriverValidUptoField(rawValid, name)
          const desc = clean(r["description"] || r["description / details"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!name) errors.push("Vehicle Type is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `vt:${norm(name)}`
          if (name && existing.some((x) => norm(x.name) === norm(name))) errors.push(`Vehicle Type "${name}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (name) seen.add(dupKey)
          return {
            index,
            cells: [name, driverValidUptoLabel(validField), desc, status || clean(r["status"])],
            displayName: name,
            payload: { name, description: desc, driver_valid_upto_field: validField, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "fuel_type":
      return {
        headers: ["Fuel Type", "PUCC Applicability", "Status"],
        sampleRow: ["Diesel", "Applicable", "Active"],
        toExportRow: (i) => [clean(i.name), puccLabel(i.pucc_applicable ?? i.puccApplicable), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const name = clean(r["fuel type"] || r["name"])
          const rawPucc = clean(r["pucc applicability"] || r["pucc_applicable"])
          const puccApplicable = !/not|false|no|0/i.test(rawPucc)
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!name) errors.push("Fuel Type is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `ft:${norm(name)}`
          if (name && existing.some((x) => norm(x.name) === norm(name))) errors.push(`Fuel Type "${name}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (name) seen.add(dupKey)
          return {
            index,
            cells: [name, puccApplicable ? "Applicable" : "Not Applicable", status || clean(r["status"])],
            displayName: name,
            payload: { name, pucc_applicable: puccApplicable, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    case "rto_code":
      return {
        headers: ["RTO Code", "RTO Location Name", "Status"],
        sampleRow: ["CG04", "Raipur", "Active"],
        toExportRow: (i) => [clean(i.code), clean(i.rto_name || i.name), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const code = clean(r["rto code"] || r["code"]).toUpperCase()
          const rtoName = clean(r["rto location name"] || r["rto name"] || r["name"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!code) errors.push("RTO Code is required")
          if (!rtoName) errors.push("RTO Location Name is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `rto:${norm(code)}`
          if (code && existing.some((x) => norm(x.code) === norm(code))) errors.push(`RTO Code "${code}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (code) seen.add(dupKey)
          return {
            index,
            cells: [code, rtoName, status || clean(r["status"])],
            displayName: `${code} – ${rtoName}`,
            payload: { code, name: rtoName, rto_name: rtoName, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }

    default:
      return {
        headers: ["Name", "Description", "Status"],
        sampleRow: ["Sample Entry", "Optional description", "Active"],
        toExportRow: (i) => [clean(i.name), clean(i.description), clean(i.status || "Active")],
        parseRow: (r, index, _l, existing, seen) => {
          const name = clean(r["name"] || r["name / value"] || r["value"])
          const desc = clean(r["description"] || r["description / details"])
          const status = normalizeStatus(r["status"])
          const errors: string[] = []
          if (!name) errors.push("Name is required")
          if (!status) errors.push("Status must be Active or Inactive")
          const dupKey = `${category}:${norm(name)}`
          if (name && existing.some((x) => norm(x.name) === norm(name))) errors.push(`"${name}" already exists`)
          else if (seen.has(dupKey)) errors.push("Duplicate row in file")
          if (name) seen.add(dupKey)
          return {
            index,
            cells: [name, desc, status || clean(r["status"])],
            displayName: name,
            payload: { name, description: desc, status: status || "Active" },
            isValid: errors.length === 0,
            errors,
          }
        },
      }
  }
}
