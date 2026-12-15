"use client"

import * as React from "react"
import { Check, ChevronsUpDown } from "lucide-react"

import { cn } from "@/lib/utils"
import { matchesSearch } from "@/lib/search-utils"
import { Button } from "@/components/ui/button"
import { GroupNameLabel, PrimaryDiamond, isPrimaryGroupName } from "@/components/ui/group-name-label"
import { DropdownClearButton, handleDropdownClearKeyDown } from "@/components/ui/dropdown-clear-button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

/**
 * cmdk's default search is fuzzy (the typed letters may appear anywhere, in order), so "sai traders" also matched
 * "Shiv Shakti Traders Champa" and pushed the real "Sai Traders" out of sight. Use a plain "contains" match instead
 * (ignores case and spaces).
 */
const containsFilter = (value: string, search: string) => (matchesSearch(value, search) ? 1 : 0)

export interface ComboboxOption {
  value: string
  label: string
  /** Optional muted second line shown under the label in the list (also searchable). */
  subLabel?: string
  /** Extra text that is matched by the search box but not displayed (e.g. a bank's short name). */
  keywords?: string
}

interface ComboboxProps {
  options: ComboboxOption[]
  value?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  /** Extra classes for the dropdown list (e.g. a min-width wider than the trigger). */
  popoverClassName?: string
  /** Show a small x on the field while a value is selected, to clear (unselect) it. */
  clearable?: boolean
}

export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = "Select option...",
  searchPlaceholder = "Search...",
  emptyText = "No option found.",
  disabled = false,
  className,
  popoverClassName,
  clearable = true,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false)

  const selectedOption = options.find((option) => option.value === value)
  const canClear = Boolean(clearable && value && !disabled)
  const clearSelection = () => {
    onValueChange?.("")
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          onKeyDown={(e) => handleDropdownClearKeyDown(e, canClear, clearSelection)}
          className={cn(
            "w-full justify-between font-normal",
            !value && "text-muted-foreground",
            className
          )}
        >
          <span className="min-w-0 flex-1 truncate text-left" title={selectedOption?.label}>
            {selectedOption ? <GroupNameLabel name={selectedOption.label} /> : placeholder}
          </span>
          {canClear && (
            <DropdownClearButton
              onClear={clearSelection}
              className="ml-1 h-5 w-5"
            />
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className={cn("w-[var(--radix-popover-trigger-width)] p-0", popoverClassName)}
        style={{ width: 'var(--radix-popover-trigger-width)' }}
        align="start"
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onKeyDown={(e) => handleDropdownClearKeyDown(e, canClear, clearSelection)}
      >
        <Command filter={containsFilter}>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList className="max-h-[300px] overflow-y-auto overscroll-contain">
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option, index) => (
                <CommandItem
                  key={`${option.value}-${index}`}
                  value={option.label ? `${option.label} ${option.subLabel || ""} ${option.keywords || ""} ${option.value}` : option.value}
                  onSelect={() => {
                    onValueChange?.(option.value === value ? "" : option.value)
                    setOpen(false)
                  }}
                >
                  <span className="relative mr-2 flex h-4 w-4 shrink-0 items-center justify-center">
                    {isPrimaryGroupName(option.label) && !option.subLabel && value !== option.value ? (
                      <PrimaryDiamond />
                    ) : (
                      <Check
                        className={cn(
                          "h-4 w-4",
                          value === option.value ? "opacity-100" : "opacity-0"
                        )}
                      />
                    )}
                  </span>
                  {option.subLabel ? (
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate">{option.label}</span>
                      <span className="truncate text-xs text-muted-foreground">{option.subLabel}</span>
                    </div>
                  ) : (
                    option.label
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
