/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const users = readFileSync(new URL('./with-work-manager.js', import.meta.url), 'utf8');
const vendors = readFileSync(new URL('../../vendors-app/plugins/with-work-manager.js', import.meta.url), 'utf8');

test('both apps pin WorkManager 2.12 and keep the Room constructor R8 would strip', () => {
  expect(vendors).toBe(users);
  expect(users).toContain("const WORK_VERSION = '2.12.0'");
  expect(users).toContain('details.useVersion');
  expect(users).toContain('-keep class androidx.work.impl.WorkDatabase_Impl { *; }');
  expect(users).toContain('-keep class androidx.work.impl.WorkDatabase_Impl { void <init>(); }');
  expect(users).toContain('-keep class * extends androidx.room.RoomDatabase { *; }');
  expect(users).toContain('-keep class * extends androidx.room.RoomDatabase { void <init>(); }');
  expect(users).toContain('-keepclassmembers class * extends androidx.work.InputMerger { void <init>(); }');
});
