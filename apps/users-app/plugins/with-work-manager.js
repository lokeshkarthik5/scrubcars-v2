/**
 * Release builds crash on launch because R8 full mode (on in the SDK 58 template)
 * deletes the no-arg constructor Room uses to create WorkDatabase_Impl.
 * WorkManager 2.9.1 brings Room 2.5.0, whose consumer rule names the class and
 * not the constructor. A member wildcard does not match <init> either.
 * 2.12.0 brings Room 2.7.0, whose own rule keeps the constructor. The rules
 * below keep it even if a dependency still resolves an older Room.
 *
 * The customer and garage copies of this file must stay identical.
 */
const { withProjectBuildGradle } = require('@expo/config-plugins');

const WORK_VERSION = '2.12.0';
const MARKER = 'detlio-work-runtime';

const extraProguardRules = [
  '# R8 full mode removes the constructor Room reflects on. `{ *; }` does not match <init>.',
  '-keep class androidx.work.impl.WorkDatabase_Impl { *; }',
  '-keep class androidx.work.impl.WorkDatabase_Impl { void <init>(); }',
  '-keep class * extends androidx.room.RoomDatabase { *; }',
  '-keep class * extends androidx.room.RoomDatabase { void <init>(); }',
  '-keepclassmembers class * extends androidx.work.InputMerger { void <init>(); }',
].join('\n');

const GRADLE_BLOCK = `
// ${MARKER}: align every WorkManager artifact so Room 2.7's constructor rule is the one R8 sees.
subprojects { sub ->
    sub.configurations.configureEach {
        resolutionStrategy.eachDependency { details ->
            if (details.requested.group == 'androidx.work') {
                details.useVersion '${WORK_VERSION}'
                details.because 'WorkManager ${WORK_VERSION} keeps WorkDatabase_Impl under R8'
            }
        }
    }
}
`;

function withWorkManager(config) {
  return withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      throw new Error(`Expected the Android root build.gradle to be Groovy, got ${config.modResults.language}.`);
    }
    if (config.modResults.contents.includes(MARKER)) return config;
    const anchor = 'apply plugin: "expo-root-project"';
    if (!config.modResults.contents.includes(anchor)) {
      throw new Error('Android root build.gradle has no expo-root-project apply, so WorkManager cannot be pinned.');
    }
    config.modResults.contents = config.modResults.contents.replace(anchor, `${GRADLE_BLOCK}\n${anchor}`);
    return config;
  });
}

module.exports = withWorkManager;
module.exports.extraProguardRules = extraProguardRules;
module.exports.WORK_VERSION = WORK_VERSION;
