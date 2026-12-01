import { Picker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';

import { haptic } from '@/lib/haptics';
import type { Decision } from '@/lib/types';

export type PolicyRule = { key: string; label: string; default: Decision };
export type PolicyMap = Record<string, Decision>;

export const DECISION: Record<Decision, string> = { allow: 'Erlauben', ask: 'Fragen', deny: 'Verbieten' };

/** One menu per rule: Standard (inherited) / Erlauben / Fragen / Verbieten. Same as the web editor. */
export function PolicyRows({
  rules,
  value,
  inherited,
  inheritLabel,
  onChange,
}: {
  rules: PolicyRule[];
  value: PolicyMap;
  inherited: (key: string) => Decision;
  inheritLabel: string;
  onChange: (next: PolicyMap) => void;
}) {
  return (
    <>
      {rules.map((r) => (
        <Picker
          key={r.key}
          label={r.label}
          selection={(value[r.key] ?? 'inherit') as string}
          onSelectionChange={(v: string) => {
            haptic.select();
            const next = { ...value };
            if (v === 'inherit') delete next[r.key];
            else next[r.key] = v as Decision;
            onChange(next);
          }}
          modifiers={[pickerStyle('menu')]}>
          <Text modifiers={[tag('inherit')]}>{`${inheritLabel}: ${DECISION[inherited(r.key)]}`}</Text>
          <Text modifiers={[tag('allow')]}>{DECISION.allow}</Text>
          <Text modifiers={[tag('ask')]}>{DECISION.ask}</Text>
          <Text modifiers={[tag('deny')]}>{DECISION.deny}</Text>
        </Picker>
      ))}
    </>
  );
}
