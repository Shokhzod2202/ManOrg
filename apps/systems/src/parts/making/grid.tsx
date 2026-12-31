import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { C, Txt } from '@manorg/app-native';

const ROW = 60;
const HEAD = 64;

export interface GridRow {
  key: string;
  head: ReactNode;
  cells: ReactNode[];
  /** The line of totals. */
  strong?: boolean;
}

/** A table wider than the phone: the first column stays while the others slide sideways. */
export function Grid({
  corner,
  columns,
  rows,
  cell = 64,
  testID,
}: {
  corner: string;
  columns: { key: string; label: string; under?: ReactNode }[];
  rows: GridRow[];
  /** The width of one column. */
  cell?: number;
  testID?: string;
}) {
  const line = { borderTopWidth: 1, borderTopColor: C.line } as const;
  const back = (r: GridRow) => ({ backgroundColor: r.strong ? C.mainSoft : undefined });
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        backgroundColor: C.card,
        borderRadius: C.cardRadius ?? 20,
        borderWidth: 1,
        borderColor: C.line,
        overflow: 'hidden',
      }}
    >
      <View style={{ width: '43%', maxWidth: 220, borderRightWidth: 1, borderRightColor: C.line }}>
        <View style={{ height: HEAD, justifyContent: 'flex-end', padding: 8 }}>
          <Txt size={12} w={700} color={C.muted}>
            {corner}
          </Txt>
        </View>
        {rows.map((r) => (
          <View
            key={r.key}
            style={[
              { height: ROW, justifyContent: 'center', paddingHorizontal: 10 },
              line,
              back(r),
            ]}
          >
            {r.head}
          </View>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
        <View>
          <View style={{ flexDirection: 'row', height: HEAD, alignItems: 'flex-end' }}>
            {columns.map((c) => (
              <View
                key={c.key}
                style={{ width: cell, alignItems: 'center', padding: 4, paddingBottom: 8, gap: 2 }}
              >
                <Txt size={11} w={700} center numberOfLines={3} maxFontSizeMultiplier={1.1}>
                  {c.label}
                </Txt>
                {c.under}
              </View>
            ))}
          </View>
          {rows.map((r) => (
            <View key={r.key} style={[{ flexDirection: 'row', height: ROW }, line, back(r)]}>
              {r.cells.map((x, i) => (
                <View
                  key={columns[i]?.key ?? i}
                  style={{ width: cell, alignItems: 'center', justifyContent: 'center' }}
                >
                  {x}
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
