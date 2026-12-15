'use client'

/**
 * Searchable Select.
 *
 * Same API as the shadcn/Radix Select it replaces (Select / SelectTrigger / SelectValue / SelectContent / SelectItem,
 * `value` + `onValueChange`, `clearable`, `disabled`, `placeholder`...), so every dropdown in the project is now
 * searchable without touching its call site. Built on Popover + cmdk (like the Combobox components): opening a
 * dropdown focuses a search box, typing filters the options, arrows + Enter pick one.
 *
 * How the trigger knows the selected label: every SelectItem registers its label (even while the list is closed -
 * SelectContent keeps the items mounted in a hidden node) and SelectValue reads it back.
 */

import { matchesSearch } from "@/lib/search-utils"
import * as React from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'

import { cn } from '@/lib/utils'
import { DropdownClearButton, handleDropdownClearKeyDown } from '@/components/ui/dropdown-clear-button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

interface Entry {
  node: React.ReactNode
  text: string
}

interface SelectContextValue {
  value: string
  disabled: boolean
  clearable: boolean
  open: boolean
  setOpen: (open: boolean) => void
  clear: () => void
  choose: (value: string) => void
  registry: React.MutableRefObject<Map<string, Entry>>
  selected: Entry | undefined
}

const SelectContext = React.createContext<SelectContextValue | null>(null)

function useSelectContext(): SelectContextValue {
  const ctx = React.useContext(SelectContext)
  if (!ctx) throw new Error('Select components must be used inside <Select>')
  return ctx
}

/** Plain text of a React node - what the search box matches against. */
function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children)
  return ''
}

interface SelectProps {
  value?: string
  defaultValue?: string
  // method syntax (bivariant) like Radix: lets callers pass handlers typed with a narrower union, e.g. (v: "Active" | "Inactive") => void
  onValueChange?(value: string): void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?(open: boolean): void
  disabled?: boolean
  /** Allow clearing the active selection via the clear button or clicking the selected option. */
  clearable?: boolean
  name?: string
  required?: boolean
  dir?: 'ltr' | 'rtl'
  children?: React.ReactNode
}

function Select(rawProps: SelectProps) {
  const {
    value,
    defaultValue,
    onValueChange,
    open,
    defaultOpen,
    onOpenChange,
    disabled = false,
    clearable = true,
    name,
    required,
    children,
  } = rawProps
  const isControlledValue = Object.prototype.hasOwnProperty.call(rawProps, 'value')
  const isControlledOpen = Object.prototype.hasOwnProperty.call(rawProps, 'open')

  const [internalValue, setInternalValue] = React.useState<string>(defaultValue ?? '')
  const [internalOpen, setInternalOpen] = React.useState<boolean>(defaultOpen ?? false)

  const currentValue = isControlledValue ? (value ?? '') : internalValue
  const currentOpen = isControlledOpen ? Boolean(open) : internalOpen

  const handleValueChange = React.useCallback(
    (next: string) => {
      if (!isControlledValue) setInternalValue(next)
      onValueChange?.(next)
    },
    [isControlledValue, onValueChange]
  )

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen && disabled) return
      if (!isControlledOpen) setInternalOpen(nextOpen)
      onOpenChange?.(nextOpen)
    },
    [disabled, isControlledOpen, onOpenChange]
  )

  const clear = React.useCallback(() => {
    if (disabled || !clearable) return
    handleValueChange('')
    handleOpenChange(false)
  }, [disabled, clearable, handleValueChange, handleOpenChange])

  const choose = React.useCallback(
    (next: string) => {
      if (clearable && next === currentValue) {
        // picking the selected option again clears it (same as the old Select)
        clear()
        return
      }
      handleValueChange(next)
      handleOpenChange(false)
    },
    [clearable, currentValue, clear, handleValueChange, handleOpenChange]
  )

  // label registry: items write into it while rendering; after the commit, re-render once if the label of the
  // current value changed (so the trigger never shows a stale / empty label)
  const registry = React.useRef<Map<string, Entry>>(new Map())
  const [, forceRender] = React.useReducer((n: number) => n + 1, 0)
  const lastSignature = React.useRef('')
  const selected = currentValue ? registry.current.get(currentValue) : undefined

  React.useLayoutEffect(() => {
    const entry = currentValue ? registry.current.get(currentValue) : undefined
    const signature = entry ? `${currentValue}|${entry.text}` : ''
    if (signature !== lastSignature.current) {
      lastSignature.current = signature
      forceRender()
    }
  })

  const contextValue = React.useMemo<SelectContextValue>(
    () => ({
      value: currentValue,
      disabled: Boolean(disabled),
      clearable,
      open: currentOpen,
      setOpen: handleOpenChange,
      clear,
      choose,
      registry,
      selected,
    }),
    [currentValue, disabled, clearable, currentOpen, handleOpenChange, clear, choose, selected]
  )

  return (
    <SelectContext.Provider value={contextValue}>
      <Popover open={currentOpen} onOpenChange={handleOpenChange}>
        {children}
      </Popover>
      {name ? <input type="hidden" name={name} value={currentValue} required={required} disabled={disabled} /> : null}
    </SelectContext.Provider>
  )
}

function SelectGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="select-group" role="group" className={className} {...props} />
}

function SelectValue({
  placeholder,
  children,
  className,
}: {
  placeholder?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  const ctx = useSelectContext()
  return (
    <span
      data-slot="select-value"
      className={className}
      style={{ pointerEvents: 'none' }}
      {...(ctx.selected ? {} : { 'data-placeholder': '' })}
    >
      {ctx.selected ? (children ?? ctx.selected.node) : placeholder}
    </span>
  )
}

function SelectTrigger({
  className,
  size = 'default',
  children,
  onKeyDown,
  ...props
}: React.ComponentProps<'button'> & {
  size?: 'sm' | 'default'
}) {
  const ctx = useSelectContext()
  const isDisabled = Boolean(props.disabled || ctx.disabled)
  const showClear = Boolean(ctx.clearable && ctx.value && !isDisabled)

  return (
    <PopoverTrigger asChild>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={ctx.open}
        data-slot="select-trigger"
        data-size={size}
        {...(ctx.selected ? {} : { 'data-placeholder': '' })}
        className={cn(
          "border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 dark:hover:bg-input/50 flex w-fit items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          className,
        )}
        onKeyDown={(e) => {
          handleDropdownClearKeyDown(e, showClear, ctx.clear)
          if (!e.defaultPrevented && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !isDisabled) {
            e.preventDefault()
            ctx.setOpen(true)
          }
          onKeyDown?.(e)
        }}
        {...props}
      >
        {children}
        {showClear ? (
          <span className="flex shrink-0 items-center gap-1">
            <DropdownClearButton onClear={ctx.clear} />
            <ChevronDownIcon className="size-4 opacity-50" />
          </span>
        ) : (
          <ChevronDownIcon className="size-4 opacity-50" />
        )}
      </button>
    </PopoverTrigger>
  )
}

// match on the option's text only (the Command `value` is the option id)
const filterByText = (_value: string, search: string, keywords?: string[]) =>
  matchesSearch(keywords?.[0] ?? _value, search.trim()) ? 1 : 0

function SelectContent({
  className,
  children,
  align = 'start',
  sideOffset = 4,
  onKeyDown,
  // accepted for API compatibility with the old Select
  position: _position,
  ...props
}: React.ComponentProps<typeof PopoverContent> & { position?: 'popper' | 'item-aligned' }) {
  const ctx = useSelectContext()
  const canClear = Boolean(ctx.clearable && ctx.value && !ctx.disabled)

  return (
    <>
      {/* closed: keep the items mounted (hidden) so they can register their labels for the trigger */}
      {!ctx.open && <div hidden>{children}</div>}
      <PopoverContent
        data-slot="select-content"
        align={align}
        sideOffset={sideOffset}
        className={cn('w-auto max-w-[min(32rem,calc(100vw-1rem))] p-0', className)}
        style={{ minWidth: 'var(--radix-popover-trigger-width)' }}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          handleDropdownClearKeyDown(e, canClear, ctx.clear)
          onKeyDown?.(e)
        }}
        {...props}
      >
        <Command filter={filterByText} defaultValue={ctx.value}>
          <CommandInput placeholder="Search..." />
          <CommandList className="max-h-[min(280px,var(--radix-popover-content-available-height,280px))] overscroll-contain p-1">
            <CommandEmpty>No results found.</CommandEmpty>
            {children}
          </CommandList>
        </Command>
      </PopoverContent>
    </>
  )
}

function SelectLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="select-label" className={cn('text-muted-foreground px-2 py-1.5 text-xs', className)} {...props} />
}

function SelectItem({
  className,
  children,
  value,
  disabled,
  textValue,
}: {
  className?: string
  children?: React.ReactNode
  value: string
  disabled?: boolean
  /** Text the search matches against, when the children are not plain text. */
  textValue?: string
}) {
  const ctx = useSelectContext()
  const text = textValue ?? textOf(children)

  // register the label (also while closed) so SelectValue can show it
  const prev = ctx.registry.current.get(value)
  if (!prev) ctx.registry.current.set(value, { node: children, text })
  else {
    prev.node = children
    prev.text = text
  }

  if (!ctx.open) return null

  const isSelected = ctx.value === value
  return (
    <CommandItem
      data-slot="select-item"
      data-state={isSelected ? 'checked' : 'unchecked'}
      value={value === '' ? '__empty__' : value}
      keywords={[text]}
      disabled={disabled}
      onSelect={() => ctx.choose(value)}
      className={cn(
        'w-full cursor-pointer gap-2 py-1.5 pr-8 pl-2 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground',
        isSelected && 'font-medium',
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {isSelected && (
        <span className="absolute right-2 flex size-3.5 items-center justify-center">
          <CheckIcon className="size-4" />
        </span>
      )}
    </CommandItem>
  )
}

function SelectSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="select-separator" className={cn('bg-border pointer-events-none -mx-1 my-1 h-px', className)} {...props} />
}

// Kept so existing imports keep working; the list scrolls natively, so these render nothing.
function SelectScrollUpButton(_props: React.ComponentProps<'div'>) {
  return null
}
function SelectScrollDownButton(_props: React.ComponentProps<'div'>) {
  return null
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
