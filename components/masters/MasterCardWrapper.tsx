"use client"

import React from "react"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

interface MasterCardWrapperProps {
  icon: LucideIcon
  title: string
  description: string
  isAdminOrSuper?: boolean
  subTab?: "active" | "pending"
  setSubTab?: (subTab: "active" | "pending") => void
  pendingCount?: number
  hideSubTabs?: boolean
  fillHeight?: boolean
  headerActions?: React.ReactNode
  children: React.ReactNode
}

export function MasterCardWrapper({
  icon: Icon,
  title,
  description,
  isAdminOrSuper = false,
  subTab = "active",
  setSubTab,
  pendingCount = 0,
  hideSubTabs = false,
  fillHeight = false,
  headerActions,
  children
}: MasterCardWrapperProps) {
  const showSubTabs = isAdminOrSuper && !hideSubTabs && setSubTab
  const subTabControls = showSubTabs ? (
    <div className={cn("flex", fillHeight ? "gap-1.5 ml-1" : "gap-2 mt-4")}>
      <button
        onClick={() => setSubTab('active')}
        className={cn(
          "rounded-lg font-medium transition-all",
          fillHeight ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-sm",
          subTab === 'active' ? 'bg-primary text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
        )}
      >
        Active Records
      </button>
      <button
        onClick={() => setSubTab('pending')}
        className={cn(
          "rounded-lg font-medium transition-all flex items-center",
          fillHeight ? "px-3 py-1 text-xs gap-1.5" : "px-4 py-1.5 text-sm gap-2",
          subTab === 'pending' ? 'bg-amber-500 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
        )}
      >
        Pending Approval{" "}
        {pendingCount > 0 && (
          <span className={cn(
            "px-1.5 py-0.5 rounded-full font-bold",
            fillHeight ? "text-[11px]" : "text-xs",
            subTab === 'pending' ? 'bg-white text-amber-600' : 'bg-amber-500 text-white'
          )}>
            {pendingCount}
          </span>
        )}
      </button>
    </div>
  ) : null

  return (
    <Card className={cn("shadow-xl border-none rounded-2xl bg-white", fillHeight && "md:flex-1 md:min-h-0 md:py-0 md:gap-0 overflow-hidden")}>
      <CardHeader className={cn("bg-slate-50/50 border-b", fillHeight ? "px-4 py-2 shrink-0" : "p-6")}>
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <div>
              <CardTitle className={cn("font-bold flex items-center gap-2", fillHeight ? "text-base" : "text-xl")}>
                <Icon className={cn("text-primary", fillHeight ? "h-4 w-4" : "h-5 w-5")} />
                {title}
              </CardTitle>
              {!fillHeight && <CardDescription className="mt-1">{description}</CardDescription>}
            </div>
            {fillHeight && subTabControls}
          </div>
          {headerActions && (
            <div className="flex items-center gap-2">
              {headerActions}
            </div>
          )}
        </div>
        {!fillHeight && subTabControls}
      </CardHeader>
      <CardContent className={cn("p-0", fillHeight && "md:flex-1 md:min-h-0 md:flex md:flex-col")}>
        {children}
      </CardContent>
    </Card>
  )
}
