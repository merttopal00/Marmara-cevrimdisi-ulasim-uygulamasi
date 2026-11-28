import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MODE_META, TransitMode } from '@marmara/routing-core';

interface ModeBadgeProps {
  mode: TransitMode;
  shortName?: string;
  color?: string;
  compact?: boolean;
}

export const ModeBadge: React.FC<ModeBadgeProps> = ({
  mode,
  shortName,
  color,
  compact = false,
}) => {
  const meta = MODE_META[mode];
  const bg = color ? (color.startsWith('#') ? color : `#${color}`) : meta.color;

  return (
    <View style={[styles.badge, { backgroundColor: bg }, compact && styles.compact]}>
      <Text style={[styles.text, compact && styles.compactText]} numberOfLines={1}>
        {shortName ? `${shortName}` : meta.shortLabel}
      </Text>
    </View>
  );
};

export const ModeChip: React.FC<{ mode: TransitMode }> = ({ mode }) => {
  const meta = MODE_META[mode];
  return (
    <View style={[styles.chip, { borderColor: meta.color }]}>
      <View style={[styles.dot, { backgroundColor: meta.color }]} />
      <Text style={styles.chipText}>{meta.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
    minWidth: 44,
    alignItems: 'center',
  },
  compact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    minWidth: 34,
  },
  text: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  compactText: {
    fontSize: 11,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: '#FFFFFF',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 5,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
  },
});
