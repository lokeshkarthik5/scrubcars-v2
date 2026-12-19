import type { EnquiryImportRead } from '@repo/core/api/enquiries';
import { useAddEnquiryList, useReadEnquiryList } from '@repo/core/api/hooks/use-enquiries';
import { ENQUIRY_IMPORT_FIELDS, IMPORT_FIELD_LABELS, newEnquiryClientId, type EnquiryImportField } from '@repo/core/enquiries';
import { useT, useTn } from '@repo/core/i18n';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { Edge, Raised, Recessed, RedButton } from '@repo/native-ui/finish';
import { IconChevronDown } from '@repo/native-ui/icons';
import { PressScale } from '@repo/native-ui/motion';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { Empty, FieldLabel, go, PickTile, RaisedButton, Row } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { IconFileSpreadsheet } from '@/components/enquiries/icons';
import { BarRow, EnquiryScreen } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { remapColumns, rowsToAdd } from '@/lib/enquiries-view';
import { errorText } from '@/lib/error-text';
import { importKind } from '@/lib/garage-book-2';
import { useGarageBookOn } from '@/lib/garage-book';
import { discardCached } from '@/lib/private-cache';

/** The most a file may be once read (the API takes 4 MB of base64). */
const MAX_FILE_BYTES = 2_900_000;

const QUIET = '#A8A8B2';

type Done = { added: number; duplicates: number; skipped: number; alreadyIn: number };

/**
 * Bring in a list (E6, the owner's; the web's app/book/enquiries/import/page.tsx): an Excel or
 * CSV list of people who asked and didn't book. Detlio matches its columns (the owner can change
 * any), says how many are ready, already in, or without a phone, and adds nothing until "Add N".
 * The file is read on the server and thrown away; the phone's copy is deleted once read.
 * Customers (people who came before) is Garage Book's own import.
 */
function ImportScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const bookOn = useGarageBookOn();
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [read, setRead] = useState<EnquiryImportRead | null>(null);
  const [batchId, setBatchId] = useState(() => newEnquiryClientId('imp'));
  const [done, setDone] = useState<Done | null>(null);
  const [matching, setMatching] = useState<number | null>(null);
  const extract = useReadEnquiryList();
  const commit = useAddEnquiryList();

  const readFile = (name: string, data: string, columns?: Array<EnquiryImportField | null>) =>
    extract.mutate(
      { name, dataBase64: data, ...(columns ? { columns } : {}) },
      {
        onSuccess: (answer) => setRead(answer),
        onError: (error) => {
          if (!columns) setRead(null);
          toast.error(errorText(error, t("Couldn't read that file. Try another.")));
        },
      }
    );

  const choose = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    try {
      if (importKind(asset.name, asset.mimeType) !== 'sheet') throw new Error(t('Choose an Excel (.xlsx) or CSV file.'));
      if ((asset.size ?? 0) > MAX_FILE_BYTES) throw new Error(t('{name} is too big. Try a smaller file.', { name: asset.name }));
      const data = await new File(asset.uri).base64();
      setFile({ name: asset.name, data });
      setBatchId(newEnquiryClientId('imp'));
      setDone(null);
      readFile(asset.name, data);
    } catch (error) {
      toast.error(error instanceof Error && !(error instanceof TypeError) ? error.message : t("Couldn't read that file. Try another."));
    } finally {
      discardCached([asset.uri]);
    }
  };

  const remap = (index: number, field: EnquiryImportField | null) => {
    setMatching(null);
    if (!file || !read) return;
    readFile(file.name, file.data, remapColumns(read.headers, index, field));
  };

  const kept = rowsToAdd(read);

  const add = () =>
    commit.mutate(
      { batchId, rows: kept },
      {
        onSuccess: (counts) => {
          setDone(counts);
          setRead(null);
          setFile(null);
        },
        onError: (error) => toast.error(errorText(error, t("Couldn't add the list. Try again."))),
      }
    );

  const header = matching === null ? null : (read?.headers[matching] ?? null);

  return (
    <EnquiryScreen
      gap={18}
      hasNav={!read || done !== null}
      footer={
        isOwner && read && !done ? (
          <BarRow>
            <T size={12} lh={16} color={QUIET} style={styles.flex}>
              {t('The file is read, then thrown away. Nothing is added till you tap.')}
            </T>
            <RedButton onPress={add} disabled={kept.length === 0 || commit.isPending || extract.isPending} height={52} radius={18} style={styles.addButton}>
              {commit.isPending ? t('Adding…') : t('Add {count}', { count: kept.length })}
            </RedButton>
          </BarRow>
        ) : undefined
      }
    >
      <ScreenHeader title={t('Bring in a list')} parent="/book/enquiries" />
      {!isOwner ? (
        <Empty>{t('Only the garage’s owner can bring in a list.')}</Empty>
      ) : done ? (
        <Edge radius={22} innerStyle={styles.done} testID="import-done">
          <T variant="t2" weight={600}>
            {tn(done.added, '{count} enquiry added', '{count} enquiries added')}
          </T>
          {done.duplicates + done.alreadyIn + done.skipped > 0 ? (
            <T variant="t4" weight={400} color={QUIET}>
              {[
                done.duplicates + done.alreadyIn > 0 ? tn(done.duplicates + done.alreadyIn, '{count} was already in', '{count} were already in') : null,
                done.skipped > 0 ? tn(done.skipped, '{count} had no name or phone', '{count} had no name or phone') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
          ) : null}
          <RaisedButton label={t('See them in Enquiries')} onPress={() => go('/book/enquiries?tab=all')} />
        </Edge>
      ) : (
        <>
          <View style={styles.group}>
            <FieldLabel>{t('What’s in the file?')}</FieldLabel>
            <View style={styles.grid}>
              <PickTile title={t('Enquiries')} sub={t('People who asked, not booked')} on onPress={() => undefined} />
              {bookOn ? (
                <PressScale accessibilityRole="link" accessibilityLabel={t('Customers')} onPress={() => go('/book/import')} style={styles.cell}>
                  <Raised radius={18} innerStyle={styles.customers}>
                    <T size={14} weight={600} numberOfLines={1}>
                      {t('Customers')}
                    </T>
                    <T size={12} color={QUIET} numberOfLines={1}>
                      {t('People who came before')}
                    </T>
                  </Raised>
                </PressScale>
              ) : null}
            </View>
          </View>

          <PressScale accessibilityRole="button" accessibilityLabel={file ? file.name : t('Choose a file')} disabled={extract.isPending} onPress={() => void choose()}>
            <Edge radius={18} innerStyle={styles.file}>
              <IconFileSpreadsheet size={22} color="#22C55E" />
              <View style={styles.flex}>
                <T variant="t3" weight={600} numberOfLines={1}>
                  {file ? file.name : t('Choose a file')}
                </T>
                <T size={12} color={QUIET}>
                  {read ? tn(read.counts.rows, '{count} row', '{count} rows') : t('Excel or CSV (from Google Sheets: Download as CSV)')}
                </T>
              </View>
              {file ? (
                <T size={13} weight={600} color="#8E8E98">
                  {t('Change')}
                </T>
              ) : null}
            </Edge>
          </PressScale>

          {extract.isPending ? (
            <T variant="t4" weight={400} color={QUIET}>
              {t('Reading your file…')}
            </T>
          ) : null}

          {read ? (
            <>
              <View>
                <FieldLabel>{t('Detlio matched your columns')}</FieldLabel>
                {read.headers.map((column, index) => (
                  <Row key={`${column.header}-${index}`} style={styles.column}>
                    <T size={14} numberOfLines={1} style={styles.flex}>
                      {`“${column.header || t('(no name)')}”`}
                    </T>
                    <T size={14} color="#8E8E98">
                      →
                    </T>
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel={t('What “{column}” holds', { column: column.header })}
                      accessibilityValue={{ text: column.field ? t(IMPORT_FIELD_LABELS[column.field]) : t('Leave out') }}
                      disabled={extract.isPending}
                      onPress={() => setMatching(index)}
                      hitSlop={6}
                    >
                      <Raised radius={10} style={styles.field} innerStyle={styles.fieldInner}>
                        <T size={13} weight={600} numberOfLines={1} style={styles.shrink}>
                          {column.field ? t(IMPORT_FIELD_LABELS[column.field]) : t('Leave out')}
                        </T>
                        <IconChevronDown size={14} color={QUIET} />
                      </Raised>
                    </PressScale>
                    <View style={[styles.mark, { backgroundColor: column.field ? '#22C55E' : '#F5A524' }]} />
                  </Row>
                ))}
              </View>

              <Recessed radius={18} innerStyle={styles.summary} testID="import-summary">
                <T size={13}>{t('{count} ready to add', { count: read.counts.ready })}</T>
                {read.counts.duplicates > 0 || read.counts.noPhone > 0 || read.counts.unsure > 0 ? (
                  <T size={13} color={QUIET}>
                    {[
                      read.counts.duplicates > 0 ? tn(read.counts.duplicates, '{count} already in your enquiries, left out', '{count} already in your enquiries, left out') : null,
                      read.counts.noPhone > 0 ? tn(read.counts.noPhone, '{count} has no phone, added without one', '{count} have no phone, added without one') : null,
                      read.counts.unsure > 0 ? tn(read.counts.unsure, '{count} has something unclear, left blank', '{count} have something unclear, left blank') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </T>
                ) : null}
              </Recessed>

              {read.rows.some((row) => row.problem) ? (
                <View style={styles.problems}>
                  {read.rows
                    .filter((row) => row.problem)
                    .slice(0, 5)
                    .map((row, index) => (
                      <T key={index} size={12} color="#F5C46B">
                        {`${row.name ?? t('No name')}: ${row.problem}`}
                      </T>
                    ))}
                </View>
              ) : null}
            </>
          ) : null}
        </>
      )}

      <ScSheet open={header !== null} onClose={() => setMatching(null)} accessibilityLabel={header ? t('What “{column}” holds', { column: header.header }) : t('Leave out')} horizontalPadding={16}>
        {header && matching !== null ? (
          <View style={styles.sheet}>
            <T variant="t2" numberOfLines={2}>
              {t('What “{column}” holds', { column: header.header })}
            </T>
            <RaisedButton label={`${t('Leave out')}${header.field === null ? ' ✓' : ''}`} onPress={() => remap(matching, null)} />
            {ENQUIRY_IMPORT_FIELDS.map((field) => (
              <RaisedButton key={field} label={`${t(IMPORT_FIELD_LABELS[field])}${header.field === field ? ' ✓' : ''}`} onPress={() => remap(matching, field)} />
            ))}
          </View>
        ) : null}
      </ScSheet>
    </EnquiryScreen>
  );
}

/** Each visit starts afresh, as the web's page does: no list or result left from last time. */
function FreshImport() {
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setVisit((n) => n + 1);
    }, [])
  );
  return <ImportScreen key={visit} />;
}

export default garageScreen(FreshImport);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  group: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '48.8%', flexGrow: 1, flexBasis: '45%' },
  customers: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 2 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  column: { minHeight: 48, gap: 10, paddingVertical: 8 },
  field: { height: 32, minWidth: 108 },
  fieldInner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingHorizontal: 8 },
  mark: { width: 8, height: 8, borderRadius: 4 },
  summary: { gap: 4, paddingHorizontal: 12, paddingVertical: 10 },
  problems: { gap: 4 },
  done: { gap: 12, padding: 16 },
  sheet: { gap: 8, paddingBottom: 8 },
  addButton: { paddingHorizontal: 20 },
}));
