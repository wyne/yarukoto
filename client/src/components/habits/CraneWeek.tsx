import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { CheckInIndex } from '@yarukoto/domain/habits';
import type { Habit } from '../../data/types';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { fonts } from '../../theme/typography';
import { craneWeek } from './cranes';
import { Crane } from './PaperCrane';

interface Props {
  habits: Habit[];
  index: CheckInIndex;
  today: string;
  date: string;
  compact?: boolean;
}

export function CraneWeek({ habits, index, today, date, compact }: Props) {
  const week = useMemo(() => craneWeek(index, habits, date, today), [index, habits, date, today]);
  const colors = useColors();
  const accent = useAccent();
  return (
    <View style={{ flexDirection: 'row', width: compact ? 182 : '100%', maxWidth: '100%', alignSelf: 'center' }}>
      {week.map((day, i) => {
        const selected = day.date === date;
        return (
          <View
            key={day.date}
            accessible={!compact}
            accessibilityLabel={`${day.date}${day.perfect ? ', perfect day' : ''}`}
            style={{
              flex: 1, alignItems: 'center', justifyContent: 'center',
              height: compact ? 26 : 64, borderRadius: compact ? 8 : 16,
              backgroundColor: !compact && selected ? '#7bb29435' : 'transparent',
            }}
          >
            {!compact && (
              <Text style={{ fontFamily: fonts.monoMedium, fontSize: 12, color: colors.textSecondary }}>
                {'MTWTFSS'[i]}
              </Text>
            )}
            <View style={{ height: compact ? 24 : 36, alignItems: 'center', justifyContent: 'center' }}>
              {day.perfect ? <Crane size={compact ? 23 : 32} date={day.date} /> : (
                <View style={{
                  width: 10, height: 10, borderRadius: 5, borderWidth: 1.5,
                  borderColor: selected ? accent : colors.ringNone, opacity: day.date > today ? 0.45 : 1,
                }} />
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}
