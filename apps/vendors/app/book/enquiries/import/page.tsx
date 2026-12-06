'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'react-toastify'
import { IconFileSpreadsheet } from '@tabler/icons-react'
import type { EnquiryImportRead } from '@repo/core/api/enquiries'
import {
  useAddEnquiryList,
  useReadEnquiryList,
} from '@repo/core/api/hooks/use-enquiries'
import {
  ENQUIRY_IMPORT_FIELDS,
  IMPORT_FIELD_LABELS,
  newEnquiryClientId,
  type EnquiryImportField,
} from '@repo/core/enquiries'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT, useTn } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import {
  BackHeader,
  PickTile,
  errorText,
  raised,
  redButton,
} from '@/components/book/parts'
import { BottomBar, EnquiryScreen } from '@/components/enquiries/parts'
import { useGarageBookOn } from '@/lib/garage-book'

/** The most a file may be once read (the API takes 4 MB of base64). */
const MAX_FILE_BYTES = 2_900_000

/**
 * Bring in a list (E6, the owner's): an Excel or CSV list of people who
 * asked and didn't book. Detlio matches its columns (the owner can change
 * any), says how many are ready, already in, or without a phone, and adds
 * nothing until "Add N". The file is read on the server and thrown away.
 * Customers (people who came before) is Garage Book's own import.
 */
export default function ImportEnquiriesPage() {
  const t = useT()
  const isOwner = useIsVendorAdmin()
  return (
    <EnquiryScreen className="gap-[18px] pb-32">
      <BackHeader title={t('Bring in a list')} back="/book/enquiries" />
      {isOwner ? <ImportBody /> : <OwnerOnlyList />}
    </EnquiryScreen>
  )
}

function OwnerOnlyList() {
  const t = useT()
  return (
    <p className="fx-edge rounded-control px-4 py-4 text-t4 text-[#A8A8B2]">
      {t('Only the garage’s owner can bring in a list.')}
    </p>
  )
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function ImportBody() {
  const t = useT()
  const tn = useTn()
  const bookOn = useGarageBookOn().on
  const [file, setFile] = useState<{ name: string; data: string } | null>(null)
  const [read, setRead] = useState<EnquiryImportRead | null>(null)
  const [batchId, setBatchId] = useState(() => newEnquiryClientId('imp'))
  const [done, setDone] = useState<{
    added: number
    duplicates: number
    skipped: number
    alreadyIn: number
  } | null>(null)
  const extract = useReadEnquiryList()
  const commit = useAddEnquiryList()
  const fileRef = useRef<HTMLInputElement>(null)

  const readFile = (
    name: string,
    data: string,
    columns?: Array<EnquiryImportField | null>
  ) =>
    extract.mutate(
      { name, dataBase64: data, ...(columns ? { columns } : {}) },
      {
        onSuccess: (answer) => setRead(answer),
        onError: (error) => {
          if (!columns) setRead(null)
          toast.error(
            errorText(error, t("Couldn't read that file. Try another."))
          )
        },
      }
    )

  const choose = async (picked: File | null) => {
    if (!picked) return
    if (picked.size > MAX_FILE_BYTES) {
      toast.error(
        t('{name} is too big. Try a smaller file.', { name: picked.name })
      )
      return
    }
    try {
      const data = await toBase64(picked)
      setFile({ name: picked.name, data })
      setBatchId(newEnquiryClientId('imp'))
      setDone(null)
      readFile(picked.name, data)
    } catch {
      toast.error(t("Couldn't read that file. Try another."))
    }
  }

  const remap = (index: number, field: EnquiryImportField | null) => {
    if (!file || !read) return
    const columns = read.headers.map((header, i) =>
      i === index
        ? field
        : header.field === field && field !== null
          ? null
          : header.field
    )
    readFile(file.name, file.data, columns)
  }

  const kept = read
    ? read.rows.filter((row) => !row.duplicate && (row.name || row.phone))
    : []

  const add = () =>
    commit.mutate(
      {
        batchId,
        rows: kept.map(
          ({ name, phone, car, service, note, askedOn, followUp }) => ({
            name,
            phone,
            car,
            service,
            note,
            askedOn,
            followUp,
          })
        ),
      },
      {
        onSuccess: (counts) => {
          setDone(counts)
          setRead(null)
          setFile(null)
        },
        onError: (error) =>
          toast.error(errorText(error, t("Couldn't add the list. Try again."))),
      }
    )

  if (done) {
    return (
      <div
        className="fx-edge flex flex-col gap-3 rounded-surface p-4"
        data-testid="import-done"
      >
        <p className="text-t2 font-semibold text-text-primary">
          {tn(done.added, '{count} enquiry added', '{count} enquiries added')}
        </p>
        {done.duplicates + done.alreadyIn + done.skipped > 0 && (
          <p className="text-t4 text-[#A8A8B2]">
            {[
              done.duplicates + done.alreadyIn > 0
                ? tn(
                    done.duplicates + done.alreadyIn,
                    '{count} was already in',
                    '{count} were already in'
                  )
                : null,
              done.skipped > 0
                ? tn(
                    done.skipped,
                    '{count} had no name or phone',
                    '{count} had no name or phone'
                  )
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        <Link
          href="/book/enquiries?tab=all"
          className={cn(
            raised,
            'grid h-12 place-items-center rounded-control text-t3 font-semibold text-text-primary'
          )}
        >
          {t('See them in Enquiries')}
        </Link>
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-t4 font-semibold text-[#D4D4DA]">
          {t('What’s in the file?')}
        </span>
        <div className="grid grid-cols-2 gap-2">
          <PickTile
            title={t('Enquiries')}
            sub={t('People who asked, not booked')}
            on
            onClick={() => undefined}
          />
          {bookOn ? (
            <Link
              href="/book/import"
              className={cn(
                raised,
                'flex min-w-0 flex-col gap-0.5 rounded-control px-3 pt-2.5 pb-2 text-left'
              )}
            >
              <span className="truncate text-[14px] font-semibold text-text-primary">
                {t('Customers')}
              </span>
              <span className="truncate text-[12px] text-[#A8A8B2]">
                {t('People who came before')}
              </span>
            </Link>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="fx-edge fx-press flex items-center gap-3 rounded-control px-3.5 py-3 text-left"
      >
        <IconFileSpreadsheet
          size={22}
          className="shrink-0 text-[#22C55E]"
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-t3 font-semibold text-text-primary">
            {file ? file.name : t('Choose a file')}
          </span>
          <span className="block text-[12px] text-[#A8A8B2]">
            {read
              ? tn(read.counts.rows, '{count} row', '{count} rows')
              : t('Excel or CSV (from Google Sheets: Download as CSV)')}
          </span>
        </span>
        {file && (
          <span className="text-[13px] font-semibold text-[#8E8E98]">
            {t('Change')}
          </span>
        )}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        className="sr-only"
        aria-label={t('Choose a spreadsheet')}
        onChange={(event) => {
          void choose(event.target.files?.[0] ?? null)
          event.target.value = ''
        }}
      />

      {extract.isPending && (
        <p className="text-t4 text-[#A8A8B2]">{t('Reading your file…')}</p>
      )}

      {read && (
        <>
          <div className="flex flex-col">
            <span className="mb-0.5 text-t4 font-semibold text-[#D4D4DA]">
              {t('Detlio matched your columns')}
            </span>
            {read.headers.map((header, index) => (
              <div
                key={`${header.header}-${index}`}
                className="flex min-h-12 items-center gap-2.5 border-b border-[#1d1d23] py-2"
              >
                <span className="min-w-0 flex-1 truncate text-[14px] text-text-primary">
                  “{header.header || t('(no name)')}”
                </span>
                <span className="text-[#8E8E98]" aria-hidden>
                  →
                </span>
                <select
                  aria-label={t('What “{column}” holds', {
                    column: header.header,
                  })}
                  value={header.field ?? ''}
                  disabled={extract.isPending}
                  onChange={(event) =>
                    remap(
                      index,
                      (event.target.value || null) as EnquiryImportField | null
                    )
                  }
                  className={cn(
                    raised,
                    'h-8 min-w-[108px] rounded-[10px] bg-transparent px-2 text-[13px] font-semibold text-text-primary outline-none'
                  )}
                >
                  <option value="" className="bg-[#141416]">
                    {t('Leave out')}
                  </option>
                  {ENQUIRY_IMPORT_FIELDS.map((field) => (
                    <option key={field} value={field} className="bg-[#141416]">
                      {t(IMPORT_FIELD_LABELS[field])}
                    </option>
                  ))}
                </select>
                <span
                  aria-hidden
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    header.field ? 'bg-[#22C55E]' : 'bg-[#F5A524]'
                  )}
                />
              </div>
            ))}
          </div>

          <div
            className="fx-recessed flex flex-col gap-1 rounded-control px-3 py-2.5 text-[13px]"
            data-testid="import-summary"
          >
            <span className="text-text-primary">
              {t('{count} ready to add', { count: read.counts.ready })}
            </span>
            {(read.counts.duplicates > 0 ||
              read.counts.noPhone > 0 ||
              read.counts.unsure > 0) && (
              <span className="text-[#A8A8B2]">
                {[
                  read.counts.duplicates > 0
                    ? tn(
                        read.counts.duplicates,
                        '{count} already in your enquiries, left out',
                        '{count} already in your enquiries, left out'
                      )
                    : null,
                  read.counts.noPhone > 0
                    ? tn(
                        read.counts.noPhone,
                        '{count} has no phone, added without one',
                        '{count} have no phone, added without one'
                      )
                    : null,
                  read.counts.unsure > 0
                    ? tn(
                        read.counts.unsure,
                        '{count} has something unclear, left blank',
                        '{count} have something unclear, left blank'
                      )
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </div>

          {read.rows.some((row) => row.problem) && (
            <ul className="flex flex-col gap-1 text-[12px] text-[#F5C46B]">
              {read.rows
                .filter((row) => row.problem)
                .slice(0, 5)
                .map((row, index) => (
                  <li key={index}>
                    {row.name ?? t('No name')}: {row.problem}
                  </li>
                ))}
            </ul>
          )}

          <BottomBar>
            <span className="min-w-0 flex-1 text-[12px] leading-4 text-[#A8A8B2]">
              {t(
                'The file is read, then thrown away. Nothing is added till you tap.'
              )}
            </span>
            <button
              type="button"
              onClick={add}
              disabled={
                kept.length === 0 || commit.isPending || extract.isPending
              }
              className={cn(
                redButton,
                'h-[52px] shrink-0 rounded-control px-5 text-t3 font-semibold'
              )}
            >
              {commit.isPending
                ? t('Adding…')
                : t('Add {count}', { count: kept.length })}
            </button>
          </BottomBar>
        </>
      )}
    </>
  )
}
