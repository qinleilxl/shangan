import type { SVGProps } from 'react'

type Props = SVGProps<SVGSVGElement> & { size?: number }

function glyph(name: string) {
  return function StudyGlyph({ size = 24, ...props }: Props) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
        <use href={'/icons/controls.svg#' + name} />
      </svg>
    )
  }
}

export const ArrowLeft = glyph('ArrowLeft')
export const ArrowRight = glyph('ArrowRight')
export const ArrowUpRight = glyph('ArrowUpRight')
export const BookmarkTop = glyph('BookmarkTop')
export const BookOpen = glyph('BookOpen')
export const BookOpenCheck = glyph('BookOpenCheck')
export const CalendarDays = glyph('CalendarDays')
export const ChartNoAxesColumn = glyph('ChartNoAxesColumn')
export const Check = glyph('Check')
export const ChevronDown = glyph('ChevronDown')
export const ChevronLeft = glyph('ChevronLeft')
export const ChevronRight = glyph('ChevronRight')
export const ChevronUp = glyph('ChevronUp')
export const CircleAlert = glyph('CircleAlert')
export const CircleCheckBig = glyph('CircleCheckBig')
export const Clock3 = glyph('Clock3')
export const CloudCheck = glyph('CloudCheck')
export const CloudOff = glyph('CloudOff')
export const CloudUpload = glyph('CloudUpload')
export const Crosshair = glyph('Crosshair')
export const Eraser = glyph('Eraser')
export const FileStack = glyph('FileStack')
export const FileText = glyph('FileText')
export const Fingerprint = glyph('Fingerprint')
export const Flag = glyph('Flag')
export const Flame = glyph('Flame')
export const Hand = glyph('Hand')
export const Highlighter = glyph('Highlighter')
export const History = glyph('History')
export const LayoutGrid = glyph('LayoutGrid')
export const Lightbulb = glyph('Lightbulb')
export const ListChecks = glyph('ListChecks')
export const LogOut = glyph('LogOut')
export const MapPin = glyph('MapPin')
export const RegionBookmark = glyph('RegionBookmark')
export const NotebookPen = glyph('NotebookPen')
export const PencilLine = glyph('PencilLine')
export const Redo2 = glyph('Redo2')
export const Search = glyph('Search')
export const SlidersHorizontal = glyph('SlidersHorizontal')
export const Star = glyph('Star')
export const Tablet = glyph('Tablet')
export const Target = glyph('Target')
export const Timer = glyph('Timer')
export const Trash2 = glyph('Trash2')
export const Undo2 = glyph('Undo2')
export const X = glyph('X')
