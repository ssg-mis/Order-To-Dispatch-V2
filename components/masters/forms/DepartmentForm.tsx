"use client"

import React from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Building2 } from "lucide-react"
import { STATUS_OPTIONS } from "../types"

export interface DepartmentFormProps {
  departmentForm: { department_code?: string; name?: string; status?: string }
  setDepartmentForm: React.Dispatch<React.SetStateAction<any>>
  editingItem?: any | null
}

export function DepartmentForm({
  departmentForm,
  setDepartmentForm,
  editingItem,
}: DepartmentFormProps) {
  const displayId = departmentForm.department_code || (editingItem?.id ? String(editingItem.id) : "")
  return (
    <div className="space-y-5 py-2">
      <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
        <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
          <Building2 className="h-4.5 w-4.5 text-blue-600" />
          <span>Department Details</span>
        </Label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="dept_id" className="text-xs font-semibold text-slate-800">ID</Label>
          <Input
            id="dept_id"
            value={displayId}
            readOnly
            className="bg-slate-100 font-mono text-xs cursor-not-allowed"
            placeholder="Auto-generated"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dept_name" className="text-xs font-semibold text-slate-800">Department Name *</Label>
          <Input
            id="dept_name"
            className="text-xs font-medium"
            value={departmentForm.name || ""}
            onChange={(e) => setDepartmentForm((prev: any) => ({ ...prev, name: e.target.value }))}
            placeholder="Enter department name"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="dept_status" className="text-xs font-semibold text-slate-800">Status</Label>
          <Select
            value={departmentForm.status || "Active"}
            onValueChange={(val) => setDepartmentForm((prev: any) => ({ ...prev, status: val }))}
          >
            <SelectTrigger id="dept_status" className="w-full text-xs">
              <SelectValue placeholder="Select status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((opt) => (
                <SelectItem key={opt} value={opt}>{opt}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
}
