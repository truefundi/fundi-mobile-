import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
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
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';

/** The API accepts voice notes of up to five minutes. */
export const MAX_VOICE_NOTE_SECONDS = 5 * 60;

export type VoiceNoteFile = { uri: string; name: string; mimeType: string; sizeBytes?: number };

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The recorded file as the API expects it. The API checks the bytes, the
 * extension and the declared type against each other, so they have to agree:
 * phones record AAC in an MP4 container, browsers usually record WebM.
 */
async function describeRecording(uri: string): Promise<VoiceNoteFile> {
  const stamp = Date.now();
  if (Platform.OS !== 'web') {
    return { uri, name: `voice-note-${stamp}.m4a`, mimeType: 'audio/mp4' };
  }
  const blob = await (await fetch(uri)).blob();
  const type = blob.type.toLowerCase();
  const [extension, mimeType] = type.includes('mp4') || type.includes('aac')
    ? ['m4a', 'audio/mp4']
    : type.includes('ogg')
      ? ['ogg', 'audio/ogg']
      : ['webm', 'audio/webm'];
  return { uri, name: `voice-note-${stamp}.${extension}`, mimeType, sizeBytes: blob.size };
}

type RecorderProps = {
  onSend: (file: VoiceNoteFile, durationSeconds: number) => void;
  onCancel: () => void;
  /** Called with a message for the user when recording cannot start or finish. */
  onError: (message: string) => void;
};

/**
 * Replaces the message box while a voice note is being recorded. Recording
 * starts as soon as this appears; the bin discards it and the arrow sends it.
 */
export function VoiceRecorderBar({ onSend, onCancel, onError }: RecorderProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [started, setStarted] = useState(false);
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
        setStarted(true);
      } catch {
        if (cancelled) return;
        onError(tr().chat.microphoneFailed);
        onCancel();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Stops the microphone and hands playback back to the speaker. */
  const stop = async () => {
    try {
      await recorder.stop();
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }
  };

  const finish = async (send: boolean) => {
    if (finishing.current) return;
    finishing.current = true;
    const length = Math.min(recorder.currentTime || seconds, MAX_VOICE_NOTE_SECONDS);
    try {
      if (started) await stop();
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
    } catch {
      onError(tr().chat.voiceNoteNotSaved);
      onCancel();
    }
  };

  // The API refuses anything longer, so the recording is sent when it reaches the limit.
  useEffect(() => {
    if (started && seconds >= MAX_VOICE_NOTE_SECONDS) void finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, seconds]);

  return (
    <View style={styles.recorder} testID="voice-recorder">
      <Pressable
        onPress={() => void finish(false)}
        accessibilityLabel={t.chat.discardVoiceNote}
        testID="voice-cancel-button"
        style={[styles.roundBtn, { backgroundColor: colors.destructive + '18' }]}
      >
        <Ionicons name="trash-outline" size={18} color={colors.destructive} />
      </Pressable>
      <View style={[styles.recorderStatus, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <View style={[styles.dot, { backgroundColor: started ? colors.destructive : colors.mutedForeground }]} />
        <Text style={[styles.recorderText, { color: colors.foreground }]} accessibilityLiveRegion="polite">
          {started ? t.chat.recording(clock(seconds)) : t.chat.startingMicrophone}
        </Text>
        <Text style={[styles.recorderLimit, { color: colors.mutedForeground }]}>{t.chat.maxDuration(clock(MAX_VOICE_NOTE_SECONDS))}</Text>
      </View>
      <Pressable
        disabled={!started}
        onPress={() => void finish(true)}
        accessibilityLabel={t.chat.sendVoiceNote}
        testID="voice-send-button"
        style={[styles.roundBtn, { backgroundColor: started ? colors.primary : colors.muted }]}
      >
        <Ionicons name="send" size={18} color={started ? colors.primaryForeground : colors.mutedForeground} />
      </Pressable>
    </View>
  );
}

type PlayerProps = {
  /** Where the audio is; the player stays disabled until it is known. */
  uri?: string | null;
  durationSeconds?: number | null;
  /** Colours of the bubble the player sits in. */
  textColor: string;
  metaColor: string;
};

/**
 * A voice note in a chat bubble. The audio is only loaded once it is first
 * played, so a long conversation does not open a player for every note.
 */
export function VoiceNotePlayer({ uri, durationSeconds, textColor, metaColor }: PlayerProps) {
  const [opened, setOpened] = useState(false);
  if (opened && uri) {
    return <LoadedVoiceNote uri={uri} durationSeconds={durationSeconds} textColor={textColor} metaColor={metaColor} />;
  }
  return (
    <PlayerLayout
      playing={false}
      progress={0}
      time={clock(durationSeconds ?? 0)}
      disabled={!uri}
      onToggle={() => setOpened(true)}
      textColor={textColor}
      metaColor={metaColor}
    />
  );
}

function LoadedVoiceNote({ uri, durationSeconds, textColor, metaColor }: PlayerProps & { uri: string }) {
  const player = useAudioPlayer(uri, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const total = status.duration || durationSeconds || 0;

  // Opened by a press on play, so start straight away.
  useEffect(() => {
    player.play();
  }, [player]);

  const toggle = () => {
    if (status.playing) {
      player.pause();
      return;
    }
    // Finished notes start again from the beginning.
    if (status.didJustFinish || (total > 0 && status.currentTime >= total - 0.05)) void player.seekTo(0);
    player.play();
  };

  return (
    <PlayerLayout
      playing={status.playing}
      progress={total > 0 ? Math.min(1, status.currentTime / total) : 0}
      time={status.playing || status.currentTime > 0 ? clock(status.currentTime) : clock(total)}
      onToggle={toggle}
      textColor={textColor}
      metaColor={metaColor}
    />
  );
}

function PlayerLayout({
  playing,
  progress,
  time,
  disabled,
  onToggle,
  textColor,
  metaColor,
}: {
  playing: boolean;
  progress: number;
  time: string;
  disabled?: boolean;
  onToggle: () => void;
  textColor: string;
  metaColor: string;
}) {
  const { t } = useLanguage();
  return (
    <View style={styles.player} testID="voice-note">
      <Pressable
        onPress={onToggle}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={playing ? t.chat.pauseVoiceNote : t.chat.playVoiceNote}
        testID="voice-note-toggle"
        hitSlop={8}
        style={[styles.playBtn, { borderColor: textColor, opacity: disabled ? 0.5 : 1 }]}
      >
        <Ionicons name={playing ? 'pause' : 'play'} size={16} color={textColor} style={playing ? null : styles.playNudge} />
      </Pressable>
      <View style={styles.playerBody}>
        <View style={[styles.track, { backgroundColor: metaColor + '55' }]}>
          <View style={[styles.trackFill, { backgroundColor: textColor, width: `${progress * 100}%` }]} />
        </View>
        <View style={styles.playerMeta}>
          <Ionicons name="mic" size={11} color={metaColor} />
          <Text style={[styles.playerTime, { color: metaColor }]}>{time}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  recorder: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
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
  player: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 190 },
  playBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  playNudge: { marginLeft: 2 },
  playerBody: { flex: 1, gap: 6 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  trackFill: { height: 4, borderRadius: 2 },
  playerMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  playerTime: { fontFamily: 'Inter_500Medium', fontSize: 11 },
});
