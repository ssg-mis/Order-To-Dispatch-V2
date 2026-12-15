"use client"

import React from "react"
import { Landmark } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { formatBankLabel, bankSearchKeywords } from "@/lib/dropdown-masters"
import type { CustomerBankAccount } from "../types"

interface BankDetailsSectionProps {
  bankAccounts?: CustomerBankAccount[]
  activeBankNames?: any[]
  bankAccountErrors?: Record<number, string | undefined>
  onFieldChangeAttempt?: (fieldName: string, applyChange: () => void) => void
  onUpdateRow?: (index: number, patch: Partial<CustomerBankAccount>) => void
  onAddRow?: () => void
  onRemoveRow?: (index: number) => void
  onIfscBlur?: (index: number, value: string) => void
  historySlot?: React.ReactNode
}

/**
 * Shared TallyPrime-style Bank Details form section used by Customer Master and Transporter Master.
 */
export function BankDetailsSection({
  bankAccounts = [],
  activeBankNames = [],
  bankAccountErrors = {},
  onFieldChangeAttempt,
  onUpdateRow = () => {},
  onAddRow = () => {},
  onRemoveRow = () => {},
  onIfscBlur = () => {},
  historySlot,
}: BankDetailsSectionProps) {
  const attempt = (fieldName: string, apply: () => void) => {
    if (onFieldChangeAttempt) onFieldChangeAttempt(fieldName, apply)
    else apply()
  }

  return (
    <div className="border-t border-slate-200 pt-4 space-y-3">
      <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
        <Label className="text-slate-900 font-bold text-base flex items-center gap-2">
          <Landmark className="h-4.5 w-4.5 text-blue-600" />
          <span>Bank Details</span>
        </Label>
        {historySlot}
      </div>

      {bankAccounts.length === 0 && (
        <div className="flex flex-col items-end space-y-2">
          <p className="text-xs text-slate-400 w-full">No bank details added.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-800 shadow-2xs"
            onClick={onAddRow}
          >
            + Add Bank Account
          </Button>
        </div>
      )}

      {bankAccounts.map((bank, index) => (
        <div key={index} className="space-y-3 pt-1">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-xs font-bold text-slate-900">
              {index === 0 ? "Primary Bank Account" : `Additional Bank Account ${index}`}
            </span>
            {index > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 font-semibold"
                onClick={() => onRemoveRow(index)}
              >
                Remove Account
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">Bank Name</Label>
              <Combobox
                options={activeBankNames.map((b: any) => ({
                  value: String(b.id),
                  label: formatBankLabel(b),
                  keywords: bankSearchKeywords(b),
                }))}
                value={bank.bank_name_id ? String(bank.bank_name_id) : ""}
                onValueChange={(val) => {
                  attempt(`Bank Name (Account ${index + 1})`, () => {
                    onUpdateRow(index, { bank_name_id: val ? parseInt(val, 10) : null })
                  })
                }}
                placeholder="Select bank"
                searchPlaceholder="Search bank..."
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">Account Holder Name</Label>
              <Input
                value={bank.account_holder_name || ""}
                onChange={(e) => {
                  const val = e.target.value
                  attempt(`Account Holder Name (Account ${index + 1})`, () => {
                    onUpdateRow(index, { account_holder_name: val })
                  })
                }}
                placeholder="Enter account holder name"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">Account Number</Label>
              <Input
                className="font-mono"
                value={bank.account_number || ""}
                onChange={(e) => {
                  const val = e.target.value
                  attempt(`Account Number (Account ${index + 1})`, () => {
                    onUpdateRow(index, { account_number: val })
                  })
                }}
                placeholder="Enter account number"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">IFSC Code</Label>
              <Input
                value={bank.ifsc_code || ""}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase()
                  attempt(`IFSC Code (Account ${index + 1})`, () => {
                    onUpdateRow(index, { ifsc_code: val })
                  })
                }}
                onBlur={(e) => onIfscBlur(index, e.target.value)}
                placeholder="Enter IFSC code"
                className={`uppercase font-mono ${bankAccountErrors[index] ? "border-red-500 focus-visible:ring-red-400" : ""}`}
              />
              {bankAccountErrors[index] && (
                <p className="text-xs text-red-500 mt-1">{bankAccountErrors[index]}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">Status</Label>
              <Select
                value={bank.status || "Active"}
                onValueChange={(val: "Active" | "Inactive") => {
                  attempt("Status", () => {
                    onUpdateRow(index, { status: val })
                  })
                }}
              >
                <SelectTrigger className="w-full h-9 border-slate-200">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {index === bankAccounts.length - 1 && (
            <div className="flex justify-end pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-3 text-xs font-semibold border-slate-300 hover:bg-slate-100 text-slate-800 shadow-2xs"
                onClick={onAddRow}
              >
                + Add Bank Account
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
