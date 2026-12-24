import React, { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';
import { vibrate } from '@/lib/haptics';
import { resolveRequestMediaUri } from '@/lib/requestMedia';

/** The API accepts voice notes of up to five minutes. */
export const MAX_VOICE_NOTE_SECONDS = 5 * 60;

export type VoiceNoteFile = { uri: string; name: string; mimeType: string; sizeBytes?: number };

/** `hold`: recording while the microphone is held. `locked`: hands free, with bin and send buttons. */
export type RecordingMode = 'hold' | 'locked';

const AAC_IN_BROWSER = 'audio/mp4;codecs=mp4a.40.2';

/**
 * One channel is plenty for a voice and halves the upload. Browsers record AAC
 * when they can: iPhones cannot play the WebM they use otherwise.
 */
const VOICE_RECORDING = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64_000,
  web: {
    mimeType:
      Platform.OS === 'web' && typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(AAC_IN_BROWSER)
        ? AAC_IN_BROWSER
        : 'audio/webm',
    bitsPerSecond: 64_000,
  },
};

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The recorded file, named after what it holds: phones record AAC in an MP4
 * container, browsers AAC or WebM (which the API converts for iPhones).
 */
async function describeRecording(uri: string): Promise<VoiceNoteFile> {
  const stamp = Date.now();
  if (Platform.OS !== 'web') {
    const file = new File(uri);
    if (!file.exists || !file.size) throw new Error('The recording is empty.');
    return { uri: file.uri, name: `voice-note-${stamp}.m4a`, mimeType: 'audio/mp4', sizeBytes: file.size };
  }
  const blob = await (await fetch(uri)).blob();
  if (!blob.size) throw new Error('The recording is empty.');
  const type = blob.type.toLowerCase();
  const [extension, mimeType] = type.includes('mp4') || type.includes('aac')
    ? ['m4a', 'audio/mp4']
    : type.includes('ogg')
      ? ['ogg', 'audio/ogg']
      : ['webm', 'audio/webm'];
  return { uri, name: `voice-note-${stamp}.${extension}`, mimeType, sizeBytes: blob.size };
}

/** Hands the sound back to the speaker, also when the phone is on silent. */
function playbackMode() {
  return setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
}

export type VoiceRecorderHandle = {
  /** Whether the microphone is really recording yet. */
  isRecording: () => boolean;
  finish: (send: boolean) => void;
};

type RecorderProps = {
  ref?: Ref<VoiceRecorderHandle>;
  mode: RecordingMode;
  onSend: (file: VoiceNoteFile, durationSeconds: number) => void;
  onCancel: () => void;
  /** Called with a message for the user when recording cannot start or finish. */
  onError: (message: string) => void;
};

/**
 * Replaces the message box while a voice note is being recorded. Recording
 * starts as soon as this appears. While the microphone is held it only shows
 * the time and how to cancel; once hands free, the bin discards the recording
 * and the arrow sends it.
 */
export function VoiceRecorderBar({ ref, mode, onSend, onCancel, onError }: RecorderProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const state = useAudioRecorderState(recorder, 250);
  const [started, setStarted] = useState(false);
  const recording = useRef(false);
  const startedAt = useRef(0);
  const finishing = useRef(false);
  const seconds = state.durationMillis / 1000;

  // Start once, when the bar appears.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (cancelled) return;
        if (!permission.granted) {
          onError(tr().chat.allowMicrophone);
          onCancel();
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (cancelled) return;
        recorder.record();
        recording.current = true;
        startedAt.current = Date.now();
        setStarted(true);
        void vibrate();
      } catch (error) {
        console.warn('Voice note: recording did not start.', error);
        if (cancelled) return;
        onError(tr().chat.microphoneFailed);
        onCancel();
      }
    })();
    return () => {
      cancelled = true;
      // Left the chat while recording: give the speaker back.
      if (!finishing.current) void playbackMode();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (send: boolean) => {
    if (finishing.current) return;
    finishing.current = true;
    // Measured here: recorders reset their own clock when they stop, each in its own unit.
    const length = recording.current ? Math.min((Date.now() - startedAt.current) / 1000, MAX_VOICE_NOTE_SECONDS) : 0;
    try {
      if (recording.current) {
        recording.current = false;
        await recorder.stop();
      }
      const uri = recorder.uri;
      if (!send) {
        onCancel();
        return;
      }
      if (!uri || length < 1) {
        onError(tr().chat.voiceNoteTooShort);
        onCancel();
        return;
      }
      onSend(await describeRecording(uri), Math.round(length * 10) / 10);
    } catch (error) {
      console.warn('Voice note: recording could not be saved.', error);
      if (send) onError(tr().chat.voiceNoteNotSaved);
      onCancel();
    } finally {
      void playbackMode();
    }
  };

  useImperativeHandle(ref, () => ({
    isRecording: () => recording.current,
    finish: (send) => void finish(send),
  }));

  // The API refuses anything longer, so the recording is sent when it reaches the limit.
  useEffect(() => {
    if (started && seconds >= MAX_VOICE_NOTE_SECONDS) void finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, seconds]);

  const held = mode === 'hold';
  return (
    <View style={styles.recorder} testID={`voice-recorder-${mode}`}>
      {held ? null : (
        <Pressable
          onPress={() => void finish(false)}
          accessibilityRole="button"
          accessibilityLabel={t.chat.discardVoiceNote}
          testID="voice-cancel-button"
          style={[styles.roundBtn, { backgroundColor: colors.destructive + '18' }]}
        >
          <Ionicons name="trash-outline" size={18} color={colors.destructive} />
        </Pressable>
      )}
      <View style={[styles.recorderStatus, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <View style={[styles.dot, { backgroundColor: started ? colors.destructive : colors.mutedForeground }]} />
        <Text numberOfLines={1} style={[styles.recorderText, { color: colors.foreground }]} accessibilityLiveRegion="polite">
          {started ? (held ? clock(seconds) : t.chat.recording(clock(seconds))) : t.chat.startingMicrophone}
        </Text>
        {held ? (
          <View style={styles.hint}>
            <Ionicons name="chevron-back" size={13} color={colors.mutedForeground} />
            <Text numberOfLines={1} style={[styles.recorderLimit, { color: colors.mutedForeground }]}>{t.chat.slideToCancel}</Text>
          </View>
        ) : (
          <Text style={[styles.recorderLimit, { color: colors.mutedForeground }]}>{t.chat.maxDuration(clock(MAX_VOICE_NOTE_SECONDS))}</Text>
        )}
      </View>
      {held ? null : (
        <Pressable
          disabled={!started}
          onPress={() => void finish(true)}
          accessibilityRole="button"
          accessibilityLabel={t.chat.sendVoiceNote}
          testID="voice-send-button"
          style={[styles.roundBtn, { backgroundColor: started ? colors.primary : colors.muted }]}
        >
          <Ionicons name="send" size={18} color={started ? colors.primaryForeground : colors.mutedForeground} />
        </Pressable>
      )}
    </View>
  );
}

/** A press this long is a hold; anything shorter is a tap. */
const HOLD_MS = 220;
/** Pushed up this far, recording goes on without holding. */
const LOCK_DISTANCE = 55;
/** Pulled left this far, the recording is thrown away. */
const CANCEL_DISTANCE = 90;

type MicrophoneProps = {
  disabled?: boolean;
  mode: RecordingMode | null;
  /** Start recording, or change a held recording to hands free. */
  onMode: (mode: RecordingMode) => void;
  recorder: React.RefObject<VoiceRecorderHandle | null>;
};

/**
 * The microphone button. Hold it to record and let go to send; push it up to
 * keep recording hands free; pull it left to cancel. A tap starts hands free.
 * It stays mounted during the whole press, or the gesture would be lost.
 */
export function MicrophoneButton({ disabled, mode, onMode, recorder }: MicrophoneProps) {
  const colors = useColors();
  const { t } = useLanguage();
  // The gesture handlers are made once; they always read the latest props.
  const latest = useRef({ disabled, onMode });
  useEffect(() => {
    latest.current = { disabled, onMode };
  });

  const press = useRef<{ phase: 'idle' | 'pressed' | 'holding'; timer?: ReturnType<typeof setTimeout> }>({ phase: 'idle' });
  useEffect(() => () => clearTimeout(press.current.timer), []);

  const [pan] = useState(() => {
    const done = () => {
      clearTimeout(press.current.timer);
      press.current.phase = 'idle';
    };
    const handsFree = () => {
      done();
      void vibrate('medium');
      latest.current.onMode('locked');
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        press.current.phase = 'pressed';
        press.current.timer = setTimeout(() => {
          press.current.phase = 'holding';
          latest.current.onMode('hold');
        }, HOLD_MS);
      },
      onPanResponderMove: (_event, gesture) => {
        if (press.current.phase === 'idle') return;
        if (gesture.dy < -LOCK_DISTANCE) {
          handsFree();
        } else if (press.current.phase === 'holding' && gesture.dx < -CANCEL_DISTANCE) {
          done();
          void vibrate();
          recorder.current?.finish(false);
        }
      },
      onPanResponderRelease: () => {
        const { phase } = press.current;
        done();
        if (phase === 'pressed') latest.current.onMode('locked');
        if (phase !== 'holding') return;
        // Let go before the microphone was ready (or to answer the permission
        // question): carry on hands free instead of losing the recording.
        if (recorder.current?.isRecording()) recorder.current.finish(true);
        else latest.current.onMode('locked');
      },
      onPanResponderTerminate: () => {
        const { phase } = press.current;
        done();
        // Something took the touch away, such as a call: nothing is sent unasked.
        if (phase === 'holding') latest.current.onMode('locked');
      },
    });
  });

  if (mode === 'locked') return null;
  const held = mode === 'hold';
  const active = held || !disabled;
  return (
    <View>
      {held ? (
        <View
          pointerEvents="none"
          accessibilityLabel={t.chat.slideUpToLock}
          testID="voice-lock-hint"
          style={[styles.lockHint, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Ionicons name="lock-closed-outline" size={16} color={colors.foreground} />
          <Ionicons name="chevron-up" size={15} color={colors.mutedForeground} />
        </View>
      ) : null}
      <View
        {...pan.panHandlers}
        accessible
        focusable={!disabled}
        accessibilityRole="button"
        accessibilityLabel={t.chat.recordVoiceNote}
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => !disabled && onMode('locked')}
        testID="chat-voice-button"
        style={[
          styles.roundBtn,
          Platform.OS === 'web' ? WEB_HOLD : null,
          { backgroundColor: active ? colors.primary : colors.muted },
          held && styles.micHeld,
        ]}
      >
        <Ionicons name="mic" size={19} color={active ? colors.primaryForeground : colors.mutedForeground} />
      </View>
    </View>
  );
}

/** Keeps a phone browser from scrolling or selecting while the button is held. */
const WEB_HOLD = { touchAction: 'none', userSelect: 'none', cursor: 'pointer' } as object;

type PlayerProps = {
  /** Where the audio is; the player stays disabled until it is known. */
  uri?: string | null;
  mimeType?: string | null;
  durationSeconds?: number | null;
  /** How loud each part is, 0 to 100; notes without it get a flat line. */
  waveform?: number[];
  /** Who recorded it: their picture closes the line until the note plays. */
  sender: { name: string; photoUri?: string | null };
  /** Time and ticks, in the corner opposite the length. */
  footer: React.ReactNode;
  /** Colours of the bubble the player sits in. */
  textColor: string;
  metaColor: string;
  bubbleColor: string;
  onLongPress?: () => void;
};

/** Phones choose the decoder from the file name. */
function audioExtension(mimeType?: string | null) {
  if (mimeType?.includes('webm')) return 'webm';
  if (mimeType?.includes('ogg')) return 'ogg';
  if (mimeType?.includes('wav')) return 'wav';
  if (mimeType?.includes('mpeg')) return 'mp3';
  if (mimeType?.includes('aac')) return 'aac';
  return 'm4a';
}

const SPEEDS = [1, 1.5, 2];
/** The speed chosen last is kept for the next notes, until the app restarts. */
let chosenSpeed = 1;
/** Stops the note that is playing when another one starts. */
let pausePlaying: (() => void) | null = null;

/**
 * A voice note in a chat bubble. The audio is only fetched once it is first
 * played, so a long conversation does not load every note.
 */
export function VoiceNotePlayer(props: PlayerProps) {
  const { uri, mimeType, durationSeconds } = props;
  const [source, setSource] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'failed'>('idle');

  const open = async () => {
    if (!uri || phase === 'loading') return;
    setPhase('loading');
    try {
      await playbackMode();
      setSource(await resolveRequestMediaUri(uri, audioExtension(mimeType)));
      setPhase('idle');
    } catch (error) {
      console.warn('Voice note: could not be loaded.', error);
      setPhase('failed');
    }
  };

  if (source) {
    return (
      <LoadedVoiceNote
        {...props}
        source={source}
        onFailed={() => {
          setSource(null);
          setPhase('failed');
        }}
      />
    );
  }
  return (
    <PlayerLayout
      {...props}
      playing={false}
      loading={phase === 'loading'}
      failed={phase === 'failed'}
      progress={0}
      time={clock(durationSeconds ?? 0)}
      disabled={!uri}
      onToggle={() => void open()}
    />
  );
}

function LoadedVoiceNote({ source, onFailed, ...props }: PlayerProps & { source: string; onFailed: () => void }) {
  const player = useAudioPlayer(source, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [speed, setSpeed] = useState(chosenSpeed);
  const total = status.duration || props.durationSeconds || 0;

  const play = () => {
    const pause = () => {
      try {
        player.pause();
      } catch {
        // Its bubble is gone, and the player with it.
      }
    };
    pausePlaying?.();
    pausePlaying = pause;
    // Faster, not higher: voices keep their pitch.
    player.shouldCorrectPitch = true;
    player.setPlaybackRate(chosenSpeed, 'high');
    setSpeed(chosenSpeed);
    player.play();
  };

  // Opened by a press on play, so start straight away.
  useEffect(() => {
    play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  const { error, didJustFinish } = status;
  useEffect(() => {
    if (!error) return;
    console.warn('Voice note: could not be played.', error);
    onFailed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  // Finished: back to the start, ready to play again.
  useEffect(() => {
    if (!didJustFinish) return;
    player.pause();
    void player.seekTo(0);
  }, [didJustFinish, player]);

  const started = !didJustFinish && (status.playing || status.currentTime > 0);
  return (
    <PlayerLayout
      {...props}
      playing={status.playing}
      progress={started && total > 0 ? Math.min(1, status.currentTime / total) : 0}
      time={clock(started ? status.currentTime : total)}
      onToggle={() => (status.playing ? player.pause() : play())}
      onSeek={(part) => void player.seekTo(part * total)}
      speed={started ? speed : undefined}
      onSpeed={() => {
        chosenSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
        setSpeed(chosenSpeed);
        player.setPlaybackRate(chosenSpeed, 'high');
      }}
    />
  );
}

const BAR_COUNT = 40;
const WAVE_HEIGHT = 26;
const FLAT_WAVE = new Array<number>(BAR_COUNT).fill(0);

type LayoutProps = PlayerProps & {
  playing: boolean;
  loading?: boolean;
  failed?: boolean;
  /** How far it has played, 0 to 1. */
  progress: number;
  time: string;
  disabled?: boolean;
  onToggle: () => void;
  /** Jump to a part of the note, 0 to 1. */
  onSeek?: (part: number) => void;
  /** Set once it plays: the picture makes way for the speed. */
  speed?: number;
  onSpeed?: () => void;
};

function PlayerLayout({
  playing,
  loading,
  failed,
  progress,
  time,
  disabled,
  onToggle,
  onSeek,
  speed,
  onSpeed,
  waveform,
  sender,
  footer,
  textColor,
  metaColor,
  bubbleColor,
  onLongPress,
}: LayoutProps) {
  const { t } = useLanguage();
  return (
    <View style={styles.player} testID="voice-note">
      <View style={styles.playerLine}>
        <Pressable
          onPress={onToggle}
          onLongPress={onLongPress}
          delayLongPress={350}
          disabled={disabled || loading}
          accessibilityRole="button"
          accessibilityLabel={playing ? t.chat.pauseVoiceNote : t.chat.playVoiceNote}
          testID="voice-note-toggle"
          hitSlop={8}
          style={[styles.playBtn, { opacity: disabled ? 0.5 : 1 }]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={textColor} />
          ) : (
            <Ionicons name={failed ? 'refresh' : playing ? 'pause' : 'play'} size={25} color={textColor} />
          )}
        </Pressable>
        <Waveform
          bars={waveform?.length ? waveform : FLAT_WAVE}
          progress={progress}
          color={textColor}
          onSeek={onSeek}
          onPress={onSeek ? undefined : disabled || loading ? undefined : onToggle}
          onLongPress={onLongPress}
        />
        <View style={styles.playerEnd}>
          {speed ? (
            <Pressable
              onPress={onSpeed}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t.chat.playbackSpeed(String(speed))}
              testID="voice-note-speed"
              style={[styles.speed, { backgroundColor: textColor + '2E' }]}
            >
              <Text style={[styles.speedText, { color: textColor }]}>{speed}×</Text>
            </Pressable>
          ) : (
            <View testID="voice-note-avatar">
              <ProfileAvatar uri={sender.photoUri} name={sender.name} size={38} />
              <View style={[styles.micBadge, { backgroundColor: bubbleColor }]}>
                <Ionicons name="mic" size={12} color={textColor} />
              </View>
            </View>
          )}
        </View>
      </View>
      <View style={styles.playerMeta}>
        <Text style={[styles.playerTime, { color: metaColor }]} testID="voice-note-time">
          {failed ? t.chat.voiceNoteUnplayable : time}
        </Text>
        <View style={styles.playerFooter}>{footer}</View>
      </View>
    </View>
  );
}

/** The note drawn as bars. Tap or drag along it to move through the note. */
function Waveform({
  bars,
  progress,
  color,
  onSeek,
  onPress,
  onLongPress,
}: {
  bars: number[];
  progress: number;
  color: string;
  onSeek?: (part: number) => void;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const [width, setWidth] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);
  // The gesture handlers are made once; they always read the latest values.
  const latest = useRef({ width, progress, onSeek });
  useEffect(() => {
    latest.current = { width, progress, onSeek };
  });
  const from = useRef(0);
  const [pan] = useState(() => {
    const part = (dx: number) => Math.min(1, Math.max(0, from.current + dx / (latest.current.width || 1)));
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) =>
        Boolean(latest.current.onSeek) && Math.abs(gesture.dx) > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = latest.current.progress;
      },
      onPanResponderMove: (_event, gesture) => setDragged(part(gesture.dx)),
      onPanResponderRelease: (_event, gesture) => {
        latest.current.onSeek?.(part(gesture.dx));
        setDragged(null);
      },
      onPanResponderTerminate: () => setDragged(null),
    });
  });
  const at = dragged ?? progress;

  return (
    <View
      {...pan.panHandlers}
      style={styles.wave}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      testID="voice-note-wave"
    >
      <Pressable
        style={styles.waveTouch}
        onPress={(event) => {
          if (!onSeek) return onPress?.();
          const { locationX, offsetX } = event.nativeEvent as unknown as { locationX?: number; offsetX?: number };
          onSeek(Math.min(1, Math.max(0, (locationX ?? offsetX ?? 0) / (width || 1))));
        }}
        onLongPress={onLongPress}
        delayLongPress={350}
        accessible={false}
      >
        <View style={styles.bars} pointerEvents="none">
          {bars.map((level, index) => (
            <View
              key={index}
              style={[
                styles.bar,
                {
                  height: 3 + (level / 100) * (WAVE_HEIGHT - 3),
                  backgroundColor: color,
                  opacity: (index + 0.5) / bars.length <= at ? 1 : 0.45,
                },
              ]}
            />
          ))}
        </View>
        <View pointerEvents="none" style={[styles.scrubber, { backgroundColor: color, left: `${at * 100}%` }]} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  recorder: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  micHeld: { transform: [{ scale: 1.2 }] },
  lockHint: {
    position: 'absolute',
    bottom: 58,
    alignSelf: 'center',
    width: 36,
    paddingVertical: 8,
    gap: 4,
    borderWidth: 1,
    borderRadius: 18,
    alignItems: 'center',
  },
  recorderStatus: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 21,
    paddingHorizontal: 14,
  },
  dot: { width: 9, height: 9, borderRadius: 5 },
  recorderText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  recorderLimit: { fontFamily: 'Inter_400Regular', fontSize: 11 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  player: { width: 246, maxWidth: '100%' },
  playerLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  playBtn: { width: 30, height: 38, alignItems: 'center', justifyContent: 'center' },
  wave: { flex: 1, height: 38 },
  waveTouch: { flex: 1, justifyContent: 'center', ...(Platform.OS === 'web' ? ({ touchAction: 'pan-y' } as object) : {}) },
  bars: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: WAVE_HEIGHT },
  bar: { width: 2, borderRadius: 1 },
  scrubber: { position: 'absolute', width: 12, height: 12, borderRadius: 6, marginLeft: -6 },
  playerEnd: { width: 44, alignItems: 'center' },
  speed: { minWidth: 42, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  speedText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  micBadge: { position: 'absolute', left: -5, bottom: -2, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  // Under the line: the length starts where the wave does, the time ends the bubble.
  playerMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingLeft: 38, marginTop: 1 },
  playerTime: { fontFamily: 'Inter_500Medium', fontSize: 11, flexShrink: 1 },
  playerFooter: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
