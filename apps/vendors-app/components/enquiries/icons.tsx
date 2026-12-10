import Svg, { Path } from 'react-native-svg';

import type { IconProps } from '@repo/native-ui/icons';
import { useColors } from '@repo/native-ui/theme';

/**
 * The Tabler icons the Enquiries screens use that @repo/native-ui/icons does not have, drawn
 * here as components/owner-icons.tsx draws its own. Same drawings as @tabler/icons-react 3.46.0
 * (MIT), the ones the web's enquiries screens import.
 */
function draw(paths: string[]) {
  return function Icon({ size = 24, stroke = 2, color }: IconProps) {
    const fallback = useColors().textPrimary;
    const paint = {
      fill: 'none' as const,
      stroke: color ?? fallback,
      strokeWidth: stroke,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const,
    };
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {paths.map((d, index) => (
          <Path key={index} d={d} {...paint} />
        ))}
      </Svg>
    );
  };
}

export const IconWalk = draw(['M12 4a1 1 0 1 0 2 0a1 1 0 1 0 -2 0', 'M7 21l3 -4', 'M16 21l-2 -4l-3 -3l1 -6', 'M6 12l2 -3l4 -1l3 3l3 1']);

export const IconFileSpreadsheet = draw([
  'M14 3v4a1 1 0 0 0 1 1h4',
  'M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2',
  'M8 11h8v7h-8l0 -7',
  'M8 15h8',
  'M11 11v7',
]);

export const IconFileImport = draw(['M14 3v4a1 1 0 0 0 1 1h4', 'M5 13v-8a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2h-5.5m-9.5 -2h7m-3 -3l3 3l-3 3']);

export const IconUserShare = draw(['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h3', 'M16 22l5 -5', 'M21 21.5v-4.5h-4.5']);

// Part B (0089): the thread's ticks, "Open Instagram", and the inbox menu's Connect accounts / Automatic replies.
export const IconChecks = draw(['M7 12l5 5l10 -10', 'M2 12l5 5m5 -5l5 -5']);

export const IconExternalLink = draw(['M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6', 'M11 13l9 -9', 'M15 4h5v5']);

export const IconPlugConnected = draw([
  'M7 12l5 5l-1.5 1.5a3.536 3.536 0 1 1 -5 -5l1.5 -1.5',
  'M17 12l-5 -5l1.5 -1.5a3.536 3.536 0 1 1 5 5l-1.5 1.5',
  'M3 21l2.5 -2.5',
  'M18.5 5.5l2.5 -2.5',
  'M10 11l-2 2',
  'M13 14l-2 2',
]);

export const IconMessageBolt = draw(['M8 9h8', 'M8 13h6', 'M13 18l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v5.5', 'M19 16l-2 3h4l-2 3']);
