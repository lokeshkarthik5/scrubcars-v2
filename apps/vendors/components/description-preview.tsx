'use client'

import { useId } from 'react'
import { IconCheck } from '@tabler/icons-react'
import { useT } from '@repo/core/i18n'
import { parseServiceDescription } from '@repo/core/service-points'

/**
 * "Customers will see" under a service's description box (P-13): the text
 * read the way the garage page reads it (core's parseServiceDescription),
 * so "- " lines show as the ticked "What's included" list while the garage
 * types. Nothing while the box is empty.
 */
export function DescriptionPreview({ text }: { text: string }) {
  const t = useT()
  const headingId = useId()
  const { intro, points, note } = parseServiceDescription(text)
  if (!intro && points.length === 0 && !note) return null
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-[10px] border border-border bg-surface-elevated/40 px-3 py-2.5"
    >
      <h3 id={headingId} className="text-[11px] font-medium text-text-secondary">
        {t('Customers will see')}
      </h3>
      {intro && <p className="mt-1 whitespace-pre-line text-[13px] text-text-primary [overflow-wrap:anywhere]">{intro}</p>}
      {points.length > 0 && (
        <ul className="mt-1 flex flex-col">
          {points.map((point, i) => (
            <li
              key={`${i}-${point}`}
              className="flex items-start gap-2 py-1 text-[13px] leading-snug text-text-primary [overflow-wrap:anywhere]"
            >
              <span
                aria-hidden="true"
                className="mt-px flex size-[16px] shrink-0 items-center justify-center rounded-full bg-success-muted"
              >
                <IconCheck size={10} stroke={3} className="text-success" />
              </span>
              {point}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-1 whitespace-pre-line text-[12px] text-text-muted [overflow-wrap:anywhere]">{note}</p>}
    </section>
  )
}
