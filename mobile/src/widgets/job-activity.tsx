import { HStack, Image, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, frame, lineLimit, monospacedDigit, padding, tint } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/** What the Lock Screen and the Dynamic Island show about a running BibuWork job. */
export type JobActivityProps = {
  title: string;
  /** Current step text, e.g. "Schritt 4 von 30" or the last tool. */
  step: string;
  status: 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';
  /** Start time in ms. The timer ticks on its own, without the app. */
  startedAt: number;
  /** Final duration text once the job ended, e.g. "3:12". */
  duration: string;
  /** 0…1, or -1 when the step count is unknown. */
  progress: number;
};

// Runs in the widget runtime: no hooks, no outside variables, only Expo UI components.
function JobActivity(props: JobActivityProps, env: LiveActivityEnvironment) {
  'widget';
  const brand = '#A78BFA';
  const active = props.status === 'running' || props.status === 'waiting' || props.status === 'paused';
  const symbol =
    props.status === 'done'
      ? 'checkmark.circle.fill'
      : props.status === 'failed'
        ? 'exclamationmark.triangle.fill'
        : props.status === 'cancelled'
          ? 'stop.circle.fill'
          : props.status === 'waiting'
            ? 'hand.raised.fill'
            : props.status === 'paused'
              ? 'pause.circle.fill'
              : 'sparkles';
  const color =
    props.status === 'done'
      ? '#30D158'
      : props.status === 'failed'
        ? '#FF453A'
        : props.status === 'waiting'
          ? '#FF9F0A'
          : props.status === 'cancelled'
            ? '#8E8E93'
            : brand;
  const label =
    props.status === 'done'
      ? 'Fertig'
      : props.status === 'failed'
        ? 'Fehlgeschlagen'
        : props.status === 'cancelled'
          ? 'Abgebrochen'
          : props.status === 'waiting'
            ? 'Wartet auf dich'
            : props.status === 'paused'
              ? 'Pausiert'
              : props.step;
  const stale = !!env.isStale && active;

  const timer = active ? (
    <Text date={new Date(props.startedAt)} dateStyle="timer" modifiers={[monospacedDigit(), font({ weight: 'semibold' })]} />
  ) : (
    <Text modifiers={[monospacedDigit(), font({ weight: 'semibold' })]}>{props.duration}</Text>
  );

  return {
    banner: (
      <VStack alignment="leading" spacing={10} modifiers={[padding({ all: 16 })]}>
        <HStack spacing={12}>
          <Image systemName={symbol} size={26} color={color} />
          <VStack alignment="leading" spacing={2}>
            <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>
            <Text modifiers={[font({ size: 14 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>
              {stale ? 'Öffne BibuWork für den aktuellen Stand' : label}
            </Text>
          </VStack>
          <Spacer />
          {timer}
        </HStack>
        {active && props.progress >= 0 && <ProgressView value={props.progress} modifiers={[tint(color)]} />}
      </VStack>
    ),
    compactLeading: <Image systemName={symbol} color={color} />,
    compactTrailing: active ? (
      <Text
        date={new Date(props.startedAt)}
        dateStyle="timer"
        modifiers={[monospacedDigit(), font({ size: 14, weight: 'semibold' }), foregroundStyle(color), frame({ maxWidth: 52 })]}
      />
    ) : (
      <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(color)]}>{props.duration}</Text>
    ),
    minimal: <Image systemName={symbol} color={color} />,
    expandedLeading: (
      <HStack spacing={8} modifiers={[padding({ leading: 4 })]}>
        <Image systemName={symbol} size={22} color={color} />
      </HStack>
    ),
    expandedCenter: <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.title}</Text>,
    expandedTrailing: timer,
    expandedBottom: (
      <VStack alignment="leading" spacing={8}>
        <Text modifiers={[font({ size: 14 }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>
          {label}
        </Text>
        {active && props.progress >= 0 && <ProgressView value={props.progress} modifiers={[tint(color)]} />}
      </VStack>
    ),
  };
}

export default createLiveActivity('BibuJob', JobActivity);
