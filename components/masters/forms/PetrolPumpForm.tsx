"use client"
import { LedgerGroupSelect } from "@/components/ledger-group-select"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { ReferenceLookupSelect } from "@/components/ui/reference-lookup-select"
import { FileUploadField, confirmBeforePicker } from "@/components/file-upload-field"
import { Button } from "@/components/ui/button"
import { Fuel, Receipt, Building2, ShieldCheck, FileText, MapPin, Plus } from "lucide-react"
import { STATUS_OPTIONS, blankCustomerAddress, blankCustomerBankAccount, IFSC_REGEX, type CustomerAddress, type CustomerBankAccount } from "../types"
import { BankDetailsSection } from "./BankDetailsSection"
import { AddressLocationFields } from "@/components/masters/forms/AddressLocationFields"
import { previewAdditionalAddressCode } from "@/lib/address"
import { PetrolPumpSectionalHistoryTable } from "@/components/petrol-pump-sectional-history-table"

export interface PetrolPumpFormProps {
  petrolPumpForm: any
  setPetrolPumpForm: React.Dispatch<React.SetStateAction<any>>
  editingItem: any
  handlePetrolPumpFieldChangeAttempt: (fieldName: string, section: any, applyChange: () => void) => void
  setPetrolPumpEffectiveDatesSection: (section: any) => void
  ledgerGroupOptions: any[]
  activeStates: any[]
  activeGstRegStatuses: any[]
  activeGstRegTypes: any[]
  activeMsmeRegTypes: any[]
  activeMsmeActivityTypes?: any[]
  activeFssaiLicenceTypes: any[]
  activeBankNames?: any[]
  handlePartyPanBlur?: (val?: any) => void
  handlePartyGstinBlur?: (val?: any) => void
  partyFormErrors?: any
  handleFileUpload: (file: File, fieldName: any) => Promise<void> | void
  handleFileRemove: (fieldName: any) => Promise<void> | void
}

export function PetrolPumpForm({
  petrolPumpForm,
  setPetrolPumpForm,
  editingItem,
  handlePetrolPumpFieldChangeAttempt,
  setPetrolPumpEffectiveDatesSection,
  ledgerGroupOptions,
  activeStates,
  activeGstRegStatuses,
  activeGstRegTypes,
  activeMsmeRegTypes,
  activeMsmeActivityTypes,
  activeFssaiLicenceTypes,
  activeBankNames = [],
  handlePartyPanBlur,
  handlePartyGstinBlur,
  partyFormErrors = {},
  handleFileUpload,
  handleFileRemove,
}: PetrolPumpFormProps) {
  const handleOpenEffectiveDatesView = useScrollRestoration();

  // --- Primary Address + Additional Addresses (same model as Customer / Transport Master), inside Basic Details ---
  const PINCODE_RE = /^[0-9]{6}$/
  const pinError = (v?: string | null) => (v && !PINCODE_RE.test(String(v)) ? "PIN Code must be exactly 6 digits" : undefined)
  const addresses: CustomerAddress[] = petrolPumpForm.addresses || []
  const setPrimary = (patch: Record<string, any>) => setPetrolPumpForm((prev: any) => ({ ...prev, ...patch }))
  const addAddressRow = () => setPetrolPumpForm((prev: any) => ({ ...prev, addresses: [...(prev.addresses || []), blankCustomerAddress()] }))
  const removeAddressRow = (index: number) =>
    setPetrolPumpForm((prev: any) => ({ ...prev, addresses: (prev.addresses || []).filter((_: any, i: number) => i !== index) }))
  const updateAddressRow = (index: number, patch: Partial<CustomerAddress>) =>
    setPetrolPumpForm((prev: any) => ({
      ...prev,
      addresses: (prev.addresses || []).map((a: CustomerAddress, i: number) => (i === index ? { ...a, ...patch } : a)),
    }))
  const statusOptions = [{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]

  // --- Bank Details (same model as Customer / Transport Master) ---
  const [bankErrors, setBankErrors] = React.useState<Record<number, string | undefined>>({})
  const handleAddBankRow = () => setPetrolPumpForm((prev: any) => ({ ...prev, bank_accounts: [...(prev.bank_accounts || []), blankCustomerBankAccount()] }))
  const handleRemoveBankRow = (index: number) => {
    setPetrolPumpForm((prev: any) => ({ ...prev, bank_accounts: (prev.bank_accounts || []).filter((_: any, i: number) => i !== index) }))
    setBankErrors(prev => { const next = { ...prev }; delete next[index]; return next })
  }
  const handleUpdateBankRow = (index: number, patch: Partial<CustomerBankAccount>) =>
    setPetrolPumpForm((prev: any) => ({
      ...prev,
      bank_accounts: (prev.bank_accounts || []).map((b: CustomerBankAccount, i: number) => (i === index ? { ...b, ...patch } : b)),
    }))
  const handleBankIfscBlur = (index: number, value: string) => {
    const normalized = value.trim().toUpperCase()
    if (normalized !== value) handleUpdateBankRow(index, { ifsc_code: normalized })
    if (!normalized) { setBankErrors(prev => ({ ...prev, [index]: undefined })); return }
    setBankErrors(prev => ({ ...prev, [index]: IFSC_REGEX.test(normalized) ? undefined : "Invalid IFSC format. Expected 11 characters, e.g. SBIN0001234" }))
  }

  return (
    <div className="space-y-5 py-2">
      {/* Petrol Pump Basic Details */}
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Fuel className="h-4.5 w-4.5 text-blue-600" />
            <span>Petrol Pump Basic Details</span>
          </Label>
          <PetrolPumpSectionalHistoryTable
              section="basic"
              petrolPumpId={editingItem?.id}
              petrolPumpName={petrolPumpForm.petrol_pump_name}
              title="Petrol Pump History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="petrol_pump_code" className="text-xs font-semibold text-slate-800">Petrol Pump Code *</Label>
            <Input
              id="petrol_pump_code"
              value={petrolPumpForm.petrol_pump_code ?? ""}
              readOnly
              className="bg-slate-100 font-mono text-xs cursor-not-allowed"
              placeholder="Auto-generated"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="petrol_pump_name" className="text-xs font-semibold text-slate-800">Name *</Label>
            <Input
              id="petrol_pump_name"
              value={petrolPumpForm.petrol_pump_name || ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('Petrol Pump Name', 'basic', () => {}) : undefined}
              onChange={e => {
                const val = e.target.value
                handlePetrolPumpFieldChangeAttempt('Petrol Pump Name', 'basic', () => setPetrolPumpForm((prev: any) => ({ ...prev, petrol_pump_name: val })))
              }}
              placeholder="Enter name"
              className={`text-xs font-medium${editingItem ? " cursor-pointer" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="status" className="text-xs font-semibold text-slate-800">Status</Label>
            <Select
              value={petrolPumpForm.status}
              onValueChange={val => handlePetrolPumpFieldChangeAttempt('Status', 'basic', () => setPetrolPumpForm((prev: any) => ({ ...prev, status: val })))}
            >
              <SelectTrigger className="w-full text-xs"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map(opt => <SelectItem key={opt} value={opt}>{opt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mobile_no" className="text-xs font-semibold text-slate-800">Mobile Number</Label>
            <Input
              id="mobile_no"
              value={petrolPumpForm.mobile_no || ""}
              readOnly={Boolean(editingItem)}
              maxLength={10}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('Mobile Number', 'basic', () => {}) : undefined}
              onChange={e => {
                const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 10)
                handlePetrolPumpFieldChangeAttempt('Mobile Number', 'basic', () => setPetrolPumpForm((prev: any) => ({ ...prev, mobile_no: val })))
              }}
              placeholder="10-digit mobile number"
              className={`text-xs font-mono${editingItem ? " cursor-pointer" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email_id" className="text-xs font-semibold text-slate-800">Email ID</Label>
            <Input
              id="email_id"
              value={petrolPumpForm.email_id || ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('Email ID', 'basic', () => {}) : undefined}
              onChange={e => {
                const val = e.target.value
                handlePetrolPumpFieldChangeAttempt('Email ID', 'basic', () => setPetrolPumpForm((prev: any) => ({ ...prev, email_id: val })))
              }}
              placeholder="email@example.com"
              className={`text-xs${editingItem ? " cursor-pointer" : ""}`}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ledger_group_id" className="text-xs font-semibold text-slate-800">Ledger Group</Label>
            <LedgerGroupSelect options={ledgerGroupOptions} value={petrolPumpForm.ledger_group_id} onChange={val => handlePetrolPumpFieldChangeAttempt('Ledger Group', 'basic', () => setPetrolPumpForm((prev: any) => ({ ...prev, ledger_group_id: val })))} className="w-full text-xs" />
          </div>
        </div>

        {/* Primary Address + Additional Addresses (part of Basic Details). Primary Address shows in the Petrol Pump
            History table; Additional Addresses are not part of history. */}
        <div className="pt-2 space-y-3">
          <div className="flex items-center pb-1.5 border-b border-slate-200">
            <Label className="text-slate-900 font-bold text-sm flex items-center gap-2">
              <MapPin className="h-4 w-4 text-blue-600" />
              <span>Primary Address</span>
            </Label>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50/40">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <span className="text-xs font-bold text-slate-900">Primary Address</span>
              {(petrolPumpForm.primary_address_code || petrolPumpForm.petrol_pump_code) && (
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                  {petrolPumpForm.primary_address_code || `${petrolPumpForm.petrol_pump_code}/P101`}
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="address_line1" className="text-xs font-medium text-slate-800">Address Line</Label>
              <Input
                id="address_line1"
                className="text-xs"
                value={petrolPumpForm.address_line1 ?? ""}
                onChange={e => {
                  const val = e.target.value
                  handlePetrolPumpFieldChangeAttempt("Address Line", "basic", () => setPrimary({ address_line1: val }))
                }}
                placeholder="Address"
              />
            </div>
            <AddressLocationFields
              value={petrolPumpForm as any}
              activeStates={activeStates}
              onChange={(patch, label) => handlePetrolPumpFieldChangeAttempt(label || "State", "basic", () => setPrimary(patch))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pincode" className="text-xs font-medium text-slate-800">Pincode</Label>
                <Input
                  id="pincode"
                  className={`font-mono text-xs ${pinError(petrolPumpForm.pincode) ? "border-red-500 focus-visible:ring-red-400" : ""}`}
                  value={petrolPumpForm.pincode ?? ""}
                  onChange={e => {
                    const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6)
                    handlePetrolPumpFieldChangeAttempt("Pincode", "basic", () => setPrimary({ pincode: val }))
                  }}
                  placeholder="PIN Code (6 digits)"
                />
                {pinError(petrolPumpForm.pincode) && <p className="text-xs text-red-500 mt-1">{pinError(petrolPumpForm.pincode)}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-800">Status</Label>
                <Combobox
                  options={statusOptions}
                  value={petrolPumpForm.primary_address_status || "Active"}
                  onValueChange={val => val && handlePetrolPumpFieldChangeAttempt("Address Status", "basic", () => setPrimary({ primary_address_status: val }))}
                  placeholder="Select status"
                  searchPlaceholder="Search..."
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button type="button" variant="outline" size="sm" className="h-8 px-3 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-800 flex items-center gap-1 shadow-2xs" onClick={addAddressRow}>
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              <span>Add Additional Address</span>
            </Button>
          </div>
          {addresses.map((addr, index) => (
            <div key={index} className="rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50/40">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">{"Additional Address " + (index + 1)}</span>
                  {previewAdditionalAddressCode(petrolPumpForm.petrol_pump_code, addresses, index) && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                      {previewAdditionalAddressCode(petrolPumpForm.petrol_pump_code, addresses, index)}
                    </span>
                  )}
                </div>
                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 font-semibold" onClick={() => removeAddressRow(index)}>Remove</Button>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-800">Address Line</Label>
                <Input className="text-xs" value={addr.address_line_1 || ""} onChange={e => updateAddressRow(index, { address_line_1: e.target.value })} placeholder="Address" />
              </div>
              <AddressLocationFields
                value={addr as any}
                activeStates={activeStates}
                onChange={(patch) => {
                  const { state: _stateName, ...rest } = patch
                  updateAddressRow(index, rest as Partial<CustomerAddress>)
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-800">Pincode</Label>
                  <Input
                    value={addr.pincode || ""}
                    onChange={e => updateAddressRow(index, { pincode: e.target.value.replace(/[^0-9]/g, "").slice(0, 6) })}
                    placeholder="PIN Code (6 digits)"
                    className={`font-mono text-xs ${pinError(addr.pincode) ? "border-red-500 focus-visible:ring-red-400" : ""}`}
                  />
                  {pinError(addr.pincode) && <p className="text-xs text-red-500 mt-1">{pinError(addr.pincode)}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-800">Status</Label>
                  <Combobox
                    options={statusOptions}
                    value={addr.status || "Active"}
                    onValueChange={val => val && updateAddressRow(index, { status: val })}
                    placeholder="Select status"
                    searchPlaceholder="Search..."
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* GST & Tax Details */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Receipt className="h-4.5 w-4.5 text-blue-600" />
            <span>GST & Tax Details</span>
          </Label>
          <PetrolPumpSectionalHistoryTable
              section="gst"
              petrolPumpId={editingItem?.id}
              petrolPumpName={petrolPumpForm.petrol_pump_name}
              title="GST & Tax History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">PAN</Label>
            <Input
              value={petrolPumpForm.pan ?? ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('PAN', 'gst', () => {}) : undefined}
              onChange={e => handlePetrolPumpFieldChangeAttempt('PAN', 'gst', () => setPetrolPumpForm((prev: any) => ({ ...prev, pan: e.target.value })))}
              onBlur={handlePartyPanBlur}
              placeholder="ABCDE1234F"
              className={`text-xs${editingItem ? " cursor-pointer" : ""} ${partyFormErrors.pan ? 'border-red-500 focus-visible:ring-red-400' : ''}`}
            />
            {partyFormErrors.pan && <p className="text-xs text-red-500 mt-1">{partyFormErrors.pan}</p>}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">GSTIN</Label>
            <Input
              value={petrolPumpForm.gstin ?? ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('GSTIN', 'gst', () => {}) : undefined}
              onChange={e => handlePetrolPumpFieldChangeAttempt('GSTIN', 'gst', () => setPetrolPumpForm((prev: any) => ({ ...prev, gstin: e.target.value })))}
              onBlur={handlePartyGstinBlur}
              placeholder="22ABCDE1234F1Z5"
              className={`text-xs${editingItem ? " cursor-pointer" : ""} ${partyFormErrors.gstin ? 'border-red-500 focus-visible:ring-red-400' : ''}`}
            />
            {partyFormErrors.gstin && <p className="text-xs text-red-500 mt-1">{partyFormErrors.gstin}</p>}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">GST Registration Status</Label>
            <ReferenceLookupSelect
              type="is_gst_registered"
              valueKey="name"
              value={petrolPumpForm.gst_registered ?? ""}
              legacyValue={petrolPumpForm.gst_registered ?? ""}
              onValueChange={val => handlePetrolPumpFieldChangeAttempt('GST Registration Status', 'gst', () => setPetrolPumpForm((prev: any) => ({
                ...prev,
                gst_registered: val,
                ...(val !== 'Registered' ? { gst_registration_type: '', gst_registration_wef: '' } : {})
              })))}
              placeholder="Select status"
              searchPlaceholder="Search..."
            />
          </div>
        </div>
        {petrolPumpForm.gst_registered === 'Registered' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">GST Registration Type</Label>
              <ReferenceLookupSelect
                type="gst_registration_type"
                valueKey="name"
                value={petrolPumpForm.gst_registration_type ?? ""}
                legacyValue={petrolPumpForm.gst_registration_type ?? ""}
                onValueChange={val => handlePetrolPumpFieldChangeAttempt('GST Registration Type', 'gst', () => setPetrolPumpForm((prev: any) => ({ ...prev, gst_registration_type: val })))}
                placeholder="Select type"
                searchPlaceholder="Search..."
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">GST W.E.F. Date</Label>
              <Input type="date" className="text-xs" value={petrolPumpForm.gst_registration_wef?.split('T')[0] ?? ""} onChange={e => handlePetrolPumpFieldChangeAttempt('GST W.E.F Date', 'gst', () => setPetrolPumpForm((prev: any) => ({ ...prev, gst_registration_wef: e.target.value })))} />
            </div>
          </div>
        )}
      </div>

      {/* MSME Details */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Building2 className="h-4.5 w-4.5 text-blue-600" />
            <span>MSME Details</span>
          </Label>
          <PetrolPumpSectionalHistoryTable
              section="msme"
              petrolPumpId={editingItem?.id}
              petrolPumpName={petrolPumpForm.petrol_pump_name}
              title="MSME History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">MSME Registration No</Label>
            <Input
              className={`text-xs${editingItem ? " cursor-pointer" : ""}`}
              value={petrolPumpForm.msme_registration_no ?? ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('MSME Registration No', 'msme', () => {}) : undefined}
              onChange={e => handlePetrolPumpFieldChangeAttempt('MSME Registration No', 'msme', () => setPetrolPumpForm((prev: any) => ({ ...prev, msme_registration_no: e.target.value })))}
              placeholder="Enter MSME registration no"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">MSME Enterprise Type</Label>
            <ReferenceLookupSelect
              type="msme_registration_type"
              valueKey="name"
              value={petrolPumpForm.msme_registration_type ?? ""}
              legacyValue={petrolPumpForm.msme_registration_type ?? ""}
              onValueChange={val => handlePetrolPumpFieldChangeAttempt('MSME Enterprise Type', 'msme', () => setPetrolPumpForm((prev: any) => ({ ...prev, msme_registration_type: val })))}
              placeholder="Select type"
              searchPlaceholder="Search..."
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">MSME Activity Type</Label>
            <ReferenceLookupSelect
              type="msme_activity_type"
              valueKey="name"
              value={petrolPumpForm.msme_activity_type ?? ""}
              legacyValue={petrolPumpForm.msme_activity_type ?? ""}
              onValueChange={val => handlePetrolPumpFieldChangeAttempt('MSME Activity Type', 'msme', () => setPetrolPumpForm((prev: any) => ({ ...prev, msme_activity_type: val })))}
              placeholder="Select activity type"
              searchPlaceholder="Search..."
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">MSME W.E.F. Date</Label>
            <Input type="date" className="text-xs" value={petrolPumpForm.msme_registration_wef?.split('T')[0] ?? ""} onChange={e => handlePetrolPumpFieldChangeAttempt('MSME W.E.F Date', 'msme', () => setPetrolPumpForm((prev: any) => ({ ...prev, msme_registration_wef: e.target.value })))} />
          </div>
        </div>
      </div>

      {/* FSSAI Details */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-blue-600" />
            <span>FSSAI Details</span>
          </Label>
          <PetrolPumpSectionalHistoryTable
              section="fssai"
              petrolPumpId={editingItem?.id}
              petrolPumpName={petrolPumpForm.petrol_pump_name}
              title="FSSAI History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">FSSAI No</Label>
            <Input
              className={`text-xs${editingItem ? " cursor-pointer" : ""}`}
              value={petrolPumpForm.fssai_no ?? ""}
              readOnly={Boolean(editingItem)}
              onFocus={editingItem ? () => handlePetrolPumpFieldChangeAttempt('FSSAI No', 'fssai', () => {}) : undefined}
              onChange={e => handlePetrolPumpFieldChangeAttempt('FSSAI No', 'fssai', () => setPetrolPumpForm((prev: any) => ({ ...prev, fssai_no: e.target.value })))}
              placeholder="Enter FSSAI no"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">FSSAI Licence Type</Label>
            <ReferenceLookupSelect
              type="fssai_licence_type"
              valueKey="name"
              value={petrolPumpForm.fssai_licence_type ?? ""}
              legacyValue={petrolPumpForm.fssai_licence_type ?? ""}
              onValueChange={val => handlePetrolPumpFieldChangeAttempt('FSSAI Licence Type', 'fssai', () => setPetrolPumpForm((prev: any) => ({ ...prev, fssai_licence_type: val })))}
              placeholder="Select licence type"
              searchPlaceholder="Search..."
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800">FSSAI Valid Upto Date</Label>
            <Input type="date" className="text-xs" value={petrolPumpForm.fssai_valid_upto?.split('T')[0] ?? ""} onChange={e => handlePetrolPumpFieldChangeAttempt('FSSAI Valid Upto Date', 'fssai', () => setPetrolPumpForm((prev: any) => ({ ...prev, fssai_valid_upto: e.target.value })))} />
          </div>
        </div>
      </div>

      {/* Bank Details (same model as Customer Master) */}
      <BankDetailsSection
        bankAccounts={petrolPumpForm.bank_accounts || []}
        activeBankNames={activeBankNames}
        bankAccountErrors={bankErrors}
        onFieldChangeAttempt={(fieldName, applyChange) => handlePetrolPumpFieldChangeAttempt(fieldName, "bank", applyChange)}
        onUpdateRow={handleUpdateBankRow}
        onAddRow={handleAddBankRow}
        onRemoveRow={handleRemoveBankRow}
        onIfscBlur={handleBankIfscBlur}
        historySlot={
          <PetrolPumpSectionalHistoryTable
            section="bank"
            petrolPumpId={editingItem?.id}
            petrolPumpName={petrolPumpForm.petrol_pump_name}
            title="Bank Details History"
            onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
          />
        }
      />

      {/* Document Uploads */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <FileText className="h-4.5 w-4.5 text-blue-600" />
            <span>Document Uploads</span>
          </Label>
          <PetrolPumpSectionalHistoryTable
              section="documents"
              petrolPumpId={editingItem?.id}
              petrolPumpName={petrolPumpForm.petrol_pump_name}
              title="Document Uploads History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setPetrolPumpEffectiveDatesSection(sec))}
            />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <FileUploadField
            label="Aadhaar Card"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={petrolPumpForm.aadhaar_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(handlePetrolPumpFieldChangeAttempt, 'Aadhaar Card', 'documents')}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "aadhaar_upload")}
            onRemove={() => handlePetrolPumpFieldChangeAttempt('Aadhaar Card', 'documents', () => handleFileRemove("aadhaar_upload"))}
          />
          <FileUploadField
            label="PAN Card"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={petrolPumpForm.pan_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(handlePetrolPumpFieldChangeAttempt, 'PAN Card', 'documents')}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "pan_upload")}
            onRemove={() => handlePetrolPumpFieldChangeAttempt('PAN Card', 'documents', () => handleFileRemove("pan_upload"))}
          />
          <FileUploadField
            label="GST Certificate"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={petrolPumpForm.gst_certificate_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(handlePetrolPumpFieldChangeAttempt, 'GST Certificate', 'documents')}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "gst_certificate_upload")}
            onRemove={() => handlePetrolPumpFieldChangeAttempt('GST Certificate', 'documents', () => handleFileRemove("gst_certificate_upload"))}
          />
          <FileUploadField
            label="MSME Certificate"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={petrolPumpForm.msme_certificate_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(handlePetrolPumpFieldChangeAttempt, 'MSME Certificate', 'documents')}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "msme_certificate_upload")}
            onRemove={() => handlePetrolPumpFieldChangeAttempt('MSME Certificate', 'documents', () => handleFileRemove("msme_certificate_upload"))}
          />
          <FileUploadField
            label="FSSAI Certificate"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={petrolPumpForm.fssai_certificate_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(handlePetrolPumpFieldChangeAttempt, 'FSSAI Certificate', 'documents')}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "fssai_certificate_upload")}
            onRemove={() => handlePetrolPumpFieldChangeAttempt('FSSAI Certificate', 'documents', () => handleFileRemove("fssai_certificate_upload"))}
          />
        </div>
      </div>
    </div>
  )
}
