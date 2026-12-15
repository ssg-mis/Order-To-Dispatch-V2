"use client"

import React from "react"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CityOpt, PostOpt } from "@/hooks/use-address-masters"

const PINCODE_RE = /^[0-9]{6}$/

export interface RouteEndpointFieldsProps {
  title: string
  cityId: number | string | null | undefined
  postId: number | string | null | undefined
  pincode: string | null | undefined
  cities: CityOpt[]
  posts: PostOpt[]
  onCityChange: (nextCityId: number | null, shouldClearPost: boolean) => void
  onPostChange: (nextPostId: number | null) => void
  onPincodeChange: (nextPincode: string) => void
  fieldClassName?: string
  labelClassName?: string
  cardClassName?: string
}

/**
 * Shared From (Source) / To (Destination) block for Bhada Rate Route Details:
 * compulsory searchable City dropdown, optional searchable Post dropdown (both
 * fed from Reference Data), and optional 6-digit numeric Pincode input.
 */
export function RouteEndpointFields({
  title,
  cityId,
  postId,
  pincode,
  cities,
  posts,
  onCityChange,
  onPostChange,
  onPincodeChange,
  fieldClassName = "",
  labelClassName = "text-xs font-semibold text-slate-800",
  cardClassName = "rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 space-y-3",
}: RouteEndpointFieldsProps) {
  const numericCityId = cityId !== null && cityId !== undefined && cityId !== "" ? Number(cityId) : null
  const numericPostId = postId !== null && postId !== undefined && postId !== "" ? Number(postId) : null

  const cityOptions = React.useMemo(() => {
    const sorted = [...cities].sort((a, b) => a.name.localeCompare(b.name))
    const opts = sorted.map((c) => ({ value: String(c.id), label: c.name }))
    if (numericCityId && !opts.some((o) => Number(o.value) === numericCityId)) {
      opts.unshift({ value: String(numericCityId), label: `City #${numericCityId}` })
    }
    return opts
  }, [cities, numericCityId])

  const filteredPosts = React.useMemo(() => {
    const list = numericCityId
      ? posts.filter((p) => p.city_id === null || p.city_id === numericCityId)
      : posts
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name))
    const opts = sorted.map((p) => ({ value: String(p.id), label: p.name }))
    if (numericPostId && !opts.some((o) => Number(o.value) === numericPostId)) {
      const existing = posts.find((p) => p.id === numericPostId)
      opts.unshift({ value: String(numericPostId), label: existing ? existing.name : `Post #${numericPostId}` })
    }
    return opts
  }, [posts, numericCityId, numericPostId])

  const pinText = pincode ? String(pincode) : ""
  const pinInvalid = pinText.length > 0 && !PINCODE_RE.test(pinText)

  const handleCitySelect = (val: string) => {
    const nextId = val ? parseInt(val, 10) : null
    const currentPost = numericPostId ? posts.find((p) => p.id === numericPostId) : null
    const postConflictsWithCity =
      Boolean(nextId) && Boolean(currentPost?.city_id) && Number(currentPost?.city_id) !== Number(nextId)
    onCityChange(nextId, postConflictsWithCity)
  }

  return (
    <div className={cardClassName}>
      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
        <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">{title}</span>
      </div>

      <div className="space-y-1.5 min-w-0">
        <Label className={labelClassName}>City *</Label>
        <Combobox
          options={cityOptions}
          value={numericCityId ? String(numericCityId) : ""}
          onValueChange={handleCitySelect}
          placeholder="Select city"
          searchPlaceholder="Search city..."
          emptyText="No city found in Reference Data."
          className={fieldClassName}
        />
      </div>

      <div className="space-y-1.5 min-w-0">
        <Label className={labelClassName}>Post</Label>
        <Combobox
          options={filteredPosts}
          value={numericPostId ? String(numericPostId) : ""}
          onValueChange={(val) => onPostChange(val ? parseInt(val, 10) : null)}
          placeholder="Select post (optional)"
          searchPlaceholder="Search post..."
          emptyText="No post found in Reference Data."
          className={fieldClassName}
        />
      </div>

      <div className="space-y-1.5">
        <Label className={labelClassName}>Pincode</Label>
        <Input
          value={pinText}
          onChange={(e) => onPincodeChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          placeholder="PIN Code (6 digits, optional)"
          className={`font-mono text-xs ${fieldClassName} ${pinInvalid ? "border-red-500 focus-visible:ring-red-400" : ""}`}
        />
        {pinInvalid && <p className="text-xs text-red-500">PIN Code must be exactly 6 numeric digits</p>}
      </div>
    </div>
  )
}
