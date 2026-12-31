"use client"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration";

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FileUploadField, confirmBeforePicker } from "@/components/file-upload-field"
import { User, FileText, MapPin } from "lucide-react"
import { STATUS_OPTIONS } from "../types"
import { RtoCodeSelect } from "./RtoCodeSelect"
import { AddressLocationFields } from "./AddressLocationFields"
import { DriverSectionalHistoryTable } from "@/components/driver-sectional-history-table"

type DriverSectionType = "basic" | "license_rto" | "identity_address"

export interface DriverFormProps {
  driverForm: any
  setDriverForm: React.Dispatch<React.SetStateAction<any>>
  activeRtoCodes: any[]
  activeStates: any[]
  handleFileUpload: (file: File, fieldName: string) => void
  handleFileRemove: (fieldName: string) => void
  editingItem?: any | null
  handleDriverFieldChangeAttempt?: (fieldName: string, section: DriverSectionType, applyChange: () => void) => void
  setDriverEffectiveDatesSection?: (section: DriverSectionType | null) => void
}

export function DriverForm({
  driverForm,
  setDriverForm,
  activeRtoCodes,
  activeStates,
  handleFileUpload,
  handleFileRemove,
  editingItem,
  handleDriverFieldChangeAttempt,
  setDriverEffectiveDatesSection,
}: DriverFormProps) {
  const handleOpenEffectiveDatesView = useScrollRestoration();

  const attemptChange = (fieldName: string, section: DriverSectionType, applyChange: () => void) => {
    if (handleDriverFieldChangeAttempt) {
      handleDriverFieldChangeAttempt(fieldName, section, applyChange)
    } else {
      applyChange()
    }
  }

  const SectionHeader = ({
    title,
    section,
    icon: Icon,
  }: {
    title: string
    section: DriverSectionType
    icon: React.ComponentType<{ className?: string }>
  }) => (
    <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
      <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
        <Icon className="h-4.5 w-4.5 text-blue-600" />
        <span>{title}</span>
      </Label>
      <DriverSectionalHistoryTable
          section={section}
          driverId={editingItem?.id}
          onOpenView={handleOpenEffectiveDatesView((sec: any) => setDriverEffectiveDatesSection?.(sec))}
        />
    </div>
  )

  return (
    <div className="space-y-5 py-2">
      {/* 1. Basic Details */}
      <div className="space-y-3">
        <SectionHeader title="Basic Details" section="basic" icon={User} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="driver_master_id" className="text-xs font-semibold text-slate-800">Driver ID *</Label>
            <Input id="driver_master_id" value={driverForm.driver_master_id ?? ""} readOnly className="bg-slate-100 font-mono text-xs cursor-not-allowed" placeholder="Auto-generated" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="status" className="text-xs font-semibold text-slate-800">Status</Label>
            <Select
              value={driverForm.status}
              onValueChange={val => attemptChange("Status", "basic", () => setDriverForm((prev: any) => ({...prev, status: val})))}
            >
              <SelectTrigger className="w-full text-xs"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map(opt => <SelectItem key={opt} value={opt}>{opt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="driver_name" className="text-xs font-semibold text-slate-800">Driver Name *</Label>
            <Input
              id="driver_name"
              className="text-xs font-medium"
              value={driverForm.driver_name ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Driver Name", "basic", () => setDriverForm((prev: any) => ({...prev, driver_name: val})))
              }}
              placeholder="Full Name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mobile_no" className="text-xs font-semibold text-slate-800">Mobile No *</Label>
            <Input
              id="mobile_no"
              className="text-xs font-medium"
              value={driverForm.mobile_no ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Mobile No", "basic", () => setDriverForm((prev: any) => ({...prev, mobile_no: val})))
              }}
              placeholder="10-digit number"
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
              value={driverForm.email_id ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Email ID", "basic", () => setDriverForm((prev: any) => ({...prev, email_id: val})))
              }}
              placeholder="email@example.com"
            />
          </div>
        </div>
      </div>

      {/* 2. License & RTO */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <SectionHeader title="License & RTO" section="license_rto" icon={FileText} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="driving_licence_no" className="text-xs font-semibold text-slate-800">Driving Licence No *</Label>
            <Input
              id="driving_licence_no"
              className="text-xs font-medium"
              value={driverForm.driving_licence_no ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Driving Licence No", "license_rto", () => setDriverForm((prev: any) => ({...prev, driving_licence_no: val})))
              }}
              placeholder="DL Number"
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label htmlFor="rto_id" className="text-xs font-semibold text-slate-800">RTO Code (Reference)</Label>
            <RtoCodeSelect
              id="rto_id"
              value={driverForm.rto_id}
              activeRtoCodes={activeRtoCodes}
              onValueChange={val => attemptChange("RTO Code (Reference)", "license_rto", () => setDriverForm((prev: any) => ({...prev, rto_id: val ? parseInt(val, 10) : null})))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="trans_valid_upto" className="text-xs font-semibold text-slate-800">Trans Valid Upto</Label>
            <Input
              id="trans_valid_upto"
              type="date"
              className="text-xs font-medium"
              value={driverForm.trans_valid_upto?.split('T')[0] || ''}
              onChange={e => {
                const val = e.target.value
                attemptChange("Trans Valid Upto", "license_rto", () => setDriverForm((prev: any) => ({...prev, trans_valid_upto: val})))
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lmv_valid_upto" className="text-xs font-semibold text-slate-800">LMV Valid Upto</Label>
            <Input
              id="lmv_valid_upto"
              type="date"
              className="text-xs font-medium"
              value={driverForm.lmv_valid_upto?.split('T')[0] || ''}
              onChange={e => {
                const val = e.target.value
                attemptChange("LMV Valid Upto", "license_rto", () => setDriverForm((prev: any) => ({...prev, lmv_valid_upto: val})))
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <FileUploadField
            label="Driving Licence Upload"
            accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
            value={driverForm.dl_upload || ""}
            helperText="Max file size: 20 MB"
            uploading={false}
            onBeforeOpen={() => confirmBeforePicker(attemptChange, "Driving Licence Upload", "license_rto")}
            onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "dl_upload")}
            onRemove={() => attemptChange("Driving Licence Upload", "license_rto", () => handleFileRemove("dl_upload"))}
          />
        </div>
      </div>

      {/* 3. Identity & Address */}
      <div className="border-t border-slate-200 pt-4 space-y-3">
        <SectionHeader title="Identity & Address" section="identity_address" icon={MapPin} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
          <div className="space-y-1.5">
            <Label htmlFor="aadhaar_no" className="text-xs font-semibold text-slate-800 leading-5 flex items-center">Aadhaar No</Label>
            <Input
              id="aadhaar_no"
              className="h-9 text-xs font-medium"
              value={driverForm.aadhaar_no ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Aadhaar No", "identity_address", () => setDriverForm((prev: any) => ({...prev, aadhaar_no: val})))
              }}
              placeholder="12-digit number"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800 leading-5 flex items-center justify-between">
              <span>Aadhaar Upload</span>
              {Boolean(driverForm.aadhaar_upload) && (
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  Uploaded
                </span>
              )}
            </Label>
            <FileUploadField
              accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
              value={driverForm.aadhaar_upload || ""}
              helperText="Max file size: 20 MB"
              uploading={false}
              className="space-y-1.5"
              triggerClassName="h-9"
              onBeforeOpen={() => confirmBeforePicker(attemptChange, "Aadhaar Upload", "identity_address")}
              onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "aadhaar_upload")}
              onRemove={() => attemptChange("Aadhaar Upload", "identity_address", () => handleFileRemove("aadhaar_upload"))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
          <div className="space-y-1.5">
            <Label htmlFor="pan_no" className="text-xs font-semibold text-slate-800 leading-5 flex items-center">PAN No</Label>
            <Input
              id="pan_no"
              className="h-9 text-xs font-medium uppercase"
              value={driverForm.pan_no ?? ""}
              onChange={e => {
                const val = e.target.value.toUpperCase()
                attemptChange("PAN No", "identity_address", () => setDriverForm((prev: any) => ({...prev, pan_no: val})))
              }}
              placeholder="Permanent Account Number"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-800 leading-5 flex items-center justify-between">
              <span>PAN Upload</span>
              {Boolean(driverForm.pan_upload) && (
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  Uploaded
                </span>
              )}
            </Label>
            <FileUploadField
              accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,.pdf"
              value={driverForm.pan_upload || ""}
              helperText="Max file size: 20 MB"
              uploading={false}
              className="space-y-1.5"
              triggerClassName="h-9"
              onBeforeOpen={() => confirmBeforePicker(attemptChange, "PAN Upload", "identity_address")}
              onFilesSelected={(files) => files[0] && handleFileUpload(files[0], "pan_upload")}
              onRemove={() => attemptChange("PAN Upload", "identity_address", () => handleFileRemove("pan_upload"))}
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50/40">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-xs font-bold text-slate-900">Address</span>
            {(driverForm.primary_address_code || driverForm.driver_master_id) && (
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                {driverForm.primary_address_code || `${driverForm.driver_master_id}/P101`}
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="address_line1" className="text-xs font-medium text-slate-800">Address Line</Label>
            <Input
              id="address_line1"
              className="text-xs font-medium bg-white"
              value={driverForm.address_line1 ?? ""}
              onChange={e => {
                const val = e.target.value
                attemptChange("Address Line", "identity_address", () => setDriverForm((prev: any) => ({ ...prev, address_line1: val })))
              }}
              placeholder="Address"
            />
          </div>
          <AddressLocationFields
            value={driverForm as any}
            activeStates={activeStates}
            fieldClassName="bg-white"
            onChange={(patch, label) =>
              attemptChange(label, "identity_address", () => setDriverForm((prev: any) => ({ ...prev, ...patch })))
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pincode" className="text-xs font-medium text-slate-800">Pincode</Label>
              <Input
                id="pincode"
                className={`font-mono text-xs bg-white ${driverForm.pincode && !/^[0-9]{6}$/.test(String(driverForm.pincode)) ? "border-red-500 focus-visible:ring-red-400" : ""}`}
                value={driverForm.pincode ?? ""}
                onChange={e => {
                  const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 6)
                  attemptChange("Pincode", "identity_address", () => setDriverForm((prev: any) => ({ ...prev, pincode: val })))
                }}
                placeholder="PIN Code (6 digits)"
              />
              {driverForm.pincode && !/^[0-9]{6}$/.test(String(driverForm.pincode)) && (
                <p className="text-xs text-red-500 mt-1">PIN Code must be exactly 6 digits</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
