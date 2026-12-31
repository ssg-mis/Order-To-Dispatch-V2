"use client"
import { LedgerGroupSelect } from "@/components/ledger-group-select"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { FileUploadField, confirmBeforePicker } from "@/components/file-upload-field"
import { Truck, MapPin, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AddressLocationFields } from "@/components/masters/forms/AddressLocationFields"
import { previewAdditionalAddressCode } from "@/lib/address"
import { STATUS_OPTIONS, blankCustomerAddress, blankCustomerBankAccount, IFSC_REGEX, type CustomerAddress, type CustomerBankAccount } from "../types"
import { PartyParityFields } from "./PartyParityFields"
import { BankDetailsSection } from "./BankDetailsSection"
import { TransportSectionalHistoryTable } from "@/components/transport-sectional-history-table"

type TransportSectionType = "basic" | "address" | "gst" | "msme" | "fssai" | "bank" | "documents"

export interface TransportFormProps {
  transportForm: any
  setTransportForm: React.Dispatch<React.SetStateAction<any>>
  ledgerGroupOptions: any[]
  customers: any[]
  activeStates: any[]
  activeBankNames?: any[]
  bankAccountErrors?: Record<number, string | undefined>
  handleBankAccountIfscBlur?: (index: number, value: string) => void
  updateBankAccountRow?: (index: number, patch: Partial<CustomerBankAccount>) => void
  addBankAccountRow?: () => void
  removeBankAccountRow?: (index: number) => void
  activeGstRegStatuses: any[]
  activeGstRegTypes: any[]
  activeMsmeRegTypes: any[]
  activeMsmeActivityTypes?: any[]
  activeFssaiLicenceTypes: any[]
  handlePartyPanBlur?: () => void
  handlePartyGstinBlur?: () => void
  partyFormErrors?: { pan?: string; gstin?: string }
  handleFileUpload: (file: File, fieldName: string) => void
  handleFileRemove: (fieldName: string) => void
  editingItem?: any | null
  handleTransportFieldChangeAttempt?: (fieldName: string, section: TransportSectionType, applyChange: () => void) => void
  setTransportEffectiveDatesSection?: (section: TransportSectionType | null) => void
}

export function TransportForm({
  transportForm,
  setTransportForm,
  ledgerGroupOptions,
  customers,
  activeStates,
  activeBankNames = [],
  bankAccountErrors,
  handleBankAccountIfscBlur,
  updateBankAccountRow,
  addBankAccountRow,
  removeBankAccountRow,
  activeGstRegStatuses,
  activeGstRegTypes,
  activeMsmeRegTypes,
  activeMsmeActivityTypes,
  activeFssaiLicenceTypes,
  handlePartyPanBlur,
  handlePartyGstinBlur,
  partyFormErrors = {},
  handleFileUpload,
  handleFileRemove,
  editingItem,
  handleTransportFieldChangeAttempt,
  setTransportEffectiveDatesSection,
}: TransportFormProps) {
  const handleOpenEffectiveDatesView = useScrollRestoration();
  const [localBankErrors, setLocalBankErrors] = React.useState<Record<number, string | undefined>>({})
  const effectiveBankErrors = bankAccountErrors ? { ...localBankErrors, ...bankAccountErrors } : localBankErrors

  const attemptChange = (fieldName: string, section: TransportSectionType, applyChange: () => void) => {
    if (handleTransportFieldChangeAttempt) {
      handleTransportFieldChangeAttempt(fieldName, section, applyChange)
    } else {
      applyChange()
    }
  }

  // --- Primary Address + Additional Addresses (same model as Customer Master) ---
  const PINCODE_RE = /^[0-9]{6}$/
  const pinError = (v?: string | null) => (v && !PINCODE_RE.test(String(v)) ? "PIN Code must be exactly 6 digits" : undefined)
  const addresses: CustomerAddress[] = transportForm.addresses || []
  const setPrimary = (patch: Record<string, any>) => setTransportForm((prev: any) => ({ ...prev, ...patch }))
  const addAddressRow = () => setTransportForm((prev: any) => ({ ...prev, addresses: [...(prev.addresses || []), blankCustomerAddress()] }))
  const removeAddressRow = (index: number) =>
    setTransportForm((prev: any) => ({ ...prev, addresses: (prev.addresses || []).filter((_: any, i: number) => i !== index) }))
  const updateAddressRow = (index: number, patch: Partial<CustomerAddress>) =>
    setTransportForm((prev: any) => ({
      ...prev,
      addresses: (prev.addresses || []).map((a: CustomerAddress, i: number) => (i === index ? { ...a, ...patch } : a)),
    }))
  const statusOptions = [{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]

  const handleAddBankRow = addBankAccountRow ?? (() => {
    setTransportForm((prev: any) => ({ ...prev, bank_accounts: [...(prev.bank_accounts || []), blankCustomerBankAccount()] }))
  })
  const handleRemoveBankRow = removeBankAccountRow ?? ((index: number) => {
    setTransportForm((prev: any) => ({ ...prev, bank_accounts: (prev.bank_accounts || []).filter((_: any, i: number) => i !== index) }))
    setLocalBankErrors(prev => { const next = { ...prev }; delete next[index]; return next })
  })
  const handleUpdateBankRow = updateBankAccountRow ?? ((index: number, patch: Partial<CustomerBankAccount>) => {
    setTransportForm((prev: any) => ({
      ...prev,
      bank_accounts: (prev.bank_accounts || []).map((b: CustomerBankAccount, i: number) => (i === index ? { ...b, ...patch } : b)),
    }))
  })
  const handleBankIfscBlurInternal = handleBankAccountIfscBlur ?? ((index: number, value: string) => {
    const normalized = value.trim().toUpperCase()
    if (normalized !== value) handleUpdateBankRow(index, { ifsc_code: normalized })
    if (!normalized) { setLocalBankErrors(prev => ({ ...prev, [index]: undefined })); return }
    setLocalBankErrors(prev => ({ ...prev, [index]: IFSC_REGEX.test(normalized) ? undefined : "Invalid IFSC format. Expected 11 characters, e.g. SBIN0001234" }))
  })

  return (
    <div className="space-y-5 py-2">
      {/* Basic Details */}
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <Truck className="h-4.5 w-4.5 text-blue-600" />
            <span>Basic Details</span>
          </Label>
          <TransportSectionalHistoryTable
              section="basic"
              transportId={editingItem?.id}
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setTransportEffectiveDatesSection?.(sec))}
            />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="transport_master_id" className="text-xs font-semibold text-slate-800">Transport ID *</Label>
            <Input id="transport_master_id" value={transportForm.transport_master_id ?? ""} readOnly className="bg-slate-100 font-mono text-xs cursor-not-allowed" placeholder="Auto-generated" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="status" className="text-xs font-semibold text-slate-800">Status</Label>
            <Select
              value={transportForm.status}
              onValueChange={val => attemptChange("Status", "basic", () => setTransportForm((prev: any) => ({...prev, status: val})))}
            >
              <SelectTrigger className="w-full text-xs"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map(opt => <SelectItem key={opt} value={opt}>{opt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="transporter_name" className="text-xs font-semibold text-slate-800">Transporter Name *</Label>
          <Input
            id="transporter_name"
            className="text-xs font-medium"
            value={transportForm.transporter_name ?? ""}
            onChange={e => {
              const val = e.target.value
              attemptChange("Transporter Name", "basic", () => setTransportForm((prev: any) => ({...prev, transporter_name: val})))
            }}
            placeholder="Company Name"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="contact_person" className="text-xs font-semibold text-slate-800">Contact Person *</Label>
            <Input
              id="contact_person"
              className="text-xs font-medium"
              value={transportForm.contact_person ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Contact Person", "basic", () => setTransportForm((prev: any) => ({...prev, contact_person: val})))
              }}
              placeholder="Full Name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contact_number" className="text-xs font-semibold text-slate-800">Contact Number *</Label>
            <Input
              id="contact_number"
              className="text-xs font-medium"
              value={transportForm.contact_number ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Contact Number", "basic", () => setTransportForm((prev: any) => ({...prev, contact_number: val})))
              }}
              placeholder="Mobile/Phone"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="email_id" className="text-xs font-semibold text-slate-800">Email ID</Label>
            <Input
              id="email_id"
              type="email"
              className="text-xs font-medium"
              value={transportForm.email_id ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Email ID", "basic", () => setTransportForm((prev: any) => ({...prev, email_id: val})))
              }}
              placeholder="email@example.com"
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="ledger_group_id" className="text-xs font-semibold text-slate-800">Ledger Group</Label>
            <LedgerGroupSelect
              options={ledgerGroupOptions}
              value={transportForm.ledger_group_id}
              disabled={Boolean(transportForm.linked_customer_id && !transportForm.ledger_group_id)}
              onChange={val =>
                attemptChange("Ledger Group", "basic", () =>
                  setTransportForm((prev: any) => ({
                    ...prev,
                    ledger_group_id: val,
                    ...(val ? { linked_customer_id: null } : {}),
                  }))
                )
              }
              className="w-full text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="linked_customer_id" className="text-xs font-semibold text-slate-800">Linked Customer</Label>
            <Combobox
              options={customers.map((c: any) => ({ value: String(c.id), label: c.customer_name }))}
              value={transportForm.linked_customer_id ? String(transportForm.linked_customer_id) : ""}
              disabled={Boolean(transportForm.ledger_group_id && !transportForm.linked_customer_id)}
              onValueChange={val =>
                attemptChange("Linked Customer", "basic", () =>
                  setTransportForm((prev: any) => ({
                    ...prev,
                    linked_customer_id: val ? parseInt(val, 10) : null,
                    ...(val ? { ledger_group_id: "" } : {}),
                  }))
                )
              }
              placeholder="Select customer (optional)"
              searchPlaceholder="Search customer..."
            />
            <p className="text-[11px] text-slate-500">If this transporter is also a customer, link them so they don't need a separate ledger.</p>
          </div>
        </div>
      </div>

      {/* Primary Address + Additional Addresses */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
          <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
            <MapPin className="h-4.5 w-4.5 text-blue-600" />
            <span>Primary Address</span>
          </Label>
          <TransportSectionalHistoryTable
              section="address"
              transportId={editingItem?.id}
              title="Primary Address History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setTransportEffectiveDatesSection?.(sec))}
            />
        </div>

        <div className="rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50/40">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-xs font-bold text-slate-900">Primary Address</span>
            {(transportForm.primary_address_code || transportForm.transport_master_id) && (
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                {transportForm.primary_address_code || `${transportForm.transport_master_id}/P101`}
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="address_line1" className="text-xs font-medium text-slate-800">Address Line</Label>
            <Input
              id="address_line1"
              className="text-xs"
              value={transportForm.address_line1 ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Address Line", "address", () => setPrimary({ address_line1: val }))
              }}
              placeholder="Address"
            />
          </div>
          <AddressLocationFields
            value={transportForm as any}
            activeStates={activeStates}
            onChange={(patch, label) =>
              label === "State"
                ? attemptChange("State", "address", () => setPrimary(patch))
                : setPrimary(patch)
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pincode" className="text-xs font-medium text-slate-800">Pincode</Label>
              <Input
                id="pincode"
                className={`font-mono text-xs ${pinError(transportForm.pincode) ? "border-red-500 focus-visible:ring-red-400" : ""}`}
                value={transportForm.pincode ?? ""}
                onChange={e => {
                  const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6)
                  attemptChange("Pincode", "address", () => setPrimary({ pincode: val }))
                }}
                placeholder="PIN Code (6 digits)"
              />
              {pinError(transportForm.pincode) && <p className="text-xs text-red-500 mt-1">{pinError(transportForm.pincode)}</p>}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-800">Status</Label>
              <Combobox
                options={statusOptions}
                value={transportForm.primary_address_status || "Active"}
                onValueChange={val => val && setPrimary({ primary_address_status: val })}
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
                {previewAdditionalAddressCode(transportForm.transport_master_id, addresses, index) && (
                  <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    {previewAdditionalAddressCode(transportForm.transport_master_id, addresses, index)}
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

      <PartyParityFields
        form={transportForm}
        onChange={(patch) => setTransportForm((prev: any) => ({ ...prev, ...patch }))}
        onFieldChangeAttempt={(fieldName, section, applyChange) => attemptChange(fieldName, section, applyChange)}
        activeStates={activeStates}
        activeGstRegStatuses={activeGstRegStatuses}
        activeGstRegTypes={activeGstRegTypes}
        activeMsmeRegTypes={activeMsmeRegTypes}
        activeMsmeActivityTypes={activeMsmeActivityTypes}
        activeFssaiLicenceTypes={activeFssaiLicenceTypes}
        handlePartyPanBlur={handlePartyPanBlur}
        handlePartyGstinBlur={handlePartyGstinBlur}
        partyFormErrors={partyFormErrors}
        handleFileUpload={handleFileUpload}
        handleFileRemove={handleFileRemove}
        editingItem={editingItem}
        isTransport={true}
        hideState
        transportName={transportForm.transporter_name}
        onOpenTransportHistory={(sec: any) => setTransportEffectiveDatesSection?.(sec as TransportSectionType)}
      />

      {/* Bank Details (same model as Customer Master) */}
      <BankDetailsSection
        bankAccounts={transportForm.bank_accounts || []}
        activeBankNames={activeBankNames}
        bankAccountErrors={effectiveBankErrors}
        onFieldChangeAttempt={(fieldName, applyChange) => attemptChange(fieldName, "bank", applyChange)}
        onUpdateRow={handleUpdateBankRow}
        onAddRow={handleAddBankRow}
        onRemoveRow={handleRemoveBankRow}
        onIfscBlur={handleBankIfscBlurInternal}
        historySlot={
          (
            <TransportSectionalHistoryTable
              section="bank"
              transportId={editingItem?.id}
              title="Bank Details History"
              onOpenView={handleOpenEffectiveDatesView((sec: any) => setTransportEffectiveDatesSection?.(sec))}
            />
          )
        }
      />
    </div>
  )
}
