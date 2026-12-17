import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as db from '../lib/db.js';
import { useApp } from './AppContext.jsx';

const PlayerContext = createContext(null);
const PlayerTimeContext = createContext(null);

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer doit être utilisé dans <PlayerProvider>');
  return ctx;
}

export function usePlayerTime() {
  const ctx = useContext(PlayerTimeContext);
  if (!ctx) throw new Error('usePlayerTime doit être utilisé dans <PlayerProvider>');
  return ctx;
}

export const REPEAT_MODES = ['off', 'all', 'one'];

/**
 * Lecteur audio global. L'element <audio> vit ici, au-dessus des vues :
 * la lecture continue quand on change d'onglet, et l'API Media Session
 * expose les commandes sur l'ecran de verrouillage / la barre systeme.
 */
export function PlayerProvider({ children }) {
  const { tracks, updateTrack, toast, reloadVersion } = useApp();

  const audioRef = useRef(null);
  if (!audioRef.current && typeof Audio !== 'undefined') {
    audioRef.current = new Audio();
    audioRef.current.preload = 'metadata';
  }

  const urlRef = useRef(null);
  const [queue, setQueue] = useState([]);
  const [queueLabel, setQueueLabel] = useState('Toutes les pistes');
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.8);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState('off');

  const playingRef = useRef(playing);
  playingRef.current = playing;
  const indexRef = useRef(index);
  indexRef.current = index;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const playedIdsRef = useRef(new Set());
  const savedDurationIdsRef = useRef(new Set());

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const currentId = index >= 0 ? queue[index] : null;
  const current = currentId ? trackById.get(currentId) || null : null;

  /* ---------- reglages persistants ---------- */
  useEffect(() => {
    (async () => {
      const [v, r, s] = await Promise.all([
        db.getSetting('volume', 0.8),
        db.getSetting('repeat', 'off'),
        db.getSetting('shuffle', false),
      ]);
      setVolumeState(v);
      setRepeat(REPEAT_MODES.includes(r) ? r : 'off');
      setShuffle(Boolean(s));
      if (audioRef.current) audioRef.current.volume = v;
    })();
  }, [reloadVersion]);

  const setVolume = useCallback((v) => {
    const clamped = Math.min(1, Math.max(0, v));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
    db.setSetting('volume', clamped);
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((s) => {
      const next = !s;
      db.setSetting('shuffle', next);
      playedIdsRef.current = new Set(next && currentId ? [currentId] : []);
      return next;
    });
  }, [currentId]);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => {
      const next = REPEAT_MODES[(REPEAT_MODES.indexOf(r) + 1) % REPEAT_MODES.length];
      db.setSetting('repeat', next);
      return next;
    });
  }, []);

  /* ---------- source audio ---------- */
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const clearAudio = () => {
      audio.removeAttribute('src');
      audio.load();
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      setDuration(0);
      setPosition(0);
    };

    if (!current || (!(current.blob instanceof Blob) && !current.blobRef?.file)) {
      clearAudio();
      return undefined;
    }

    let cancelled = false;
    (async () => {
      const blob =
        current.blob instanceof Blob ? current.blob : await db.getBlob(db.STORES.tracks, current);
      if (cancelled) return;
      if (!blob) {
        clearAudio();
        toast(`Fichier audio introuvable : ${current.name || 'piste inconnue'}`, 'err');
        setPlaying(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const previous = urlRef.current;
      urlRef.current = url;
      audio.src = url;
      audio.load();
      if (playingRef.current) {
        audio.play().catch((err) => {
          console.warn('[audio] lecture refusée', err);
          setPlaying(false);
        });
      }
      if (previous) URL.revokeObjectURL(previous);
    })();

    return () => {
      cancelled = true;
    };
  }, [current?.id, current?.blob, current?.blobRef?.file, toast]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  /* ---------- evenements de l'element audio ---------- */
  const goNext = useCallback((auto = false) => {
    const q = queueRef.current;
    const i = indexRef.current;
    const rep = repeatRef.current;
    const shuf = shuffleRef.current;

    if (q.length === 0) {
      setIndex(-1);
      setPlaying(false);
      return;
    }

    if (shuf) {
      const currId = i >= 0 ? q[i] : null;
      if (currId) playedIdsRef.current.add(currId);
      const remaining = q
        .map((id, idx) => ({ id, idx }))
        .filter((item) => item.idx !== i && !playedIdsRef.current.has(item.id));

      if (remaining.length > 0) {
        const chosen = remaining[Math.floor(Math.random() * remaining.length)];
        playedIdsRef.current.add(chosen.id);
        setIndex(chosen.idx);
        return;
      }

      if (auto && rep === 'off') {
        playedIdsRef.current.clear();
        setPlaying(false);
        return;
      }

      playedIdsRef.current = new Set();
      if (q.length === 1) {
        if (currId) playedIdsRef.current.add(currId);
        return;
      }
      const candidates = q.map((id, idx) => ({ id, idx })).filter((item) => item.idx !== i);
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      playedIdsRef.current.add(chosen.id);
      setIndex(chosen.idx);
      return;
    }

    if (i + 1 < q.length) {
      setIndex(i + 1);
      return;
    }
    if (rep === 'all') {
      setIndex(0);
      return;
    }
    if (auto) {
      setPlaying(false);
      return;
    }
    setIndex(0);
  }, []);

  const goPrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    const q = queueRef.current;
    const prevIdx = indexRef.current > 0 ? indexRef.current - 1 : Math.max(0, q.length - 1);
    if (q[prevIdx]) playedIdsRef.current.add(q[prevIdx]);
    setIndex(prevIdx);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => setPosition(audio.currentTime);
    const onDuration = () => {
      const d = audio.duration;
      setDuration(Number.isFinite(d) ? d : 0);
      // Memorise la duree sur la piste pour l'afficher dans la liste (une seule ecriture par piste).
      if (current && !current.duration && Number.isFinite(d) && d > 0 && !savedDurationIdsRef.current.has(current.id)) {
        savedDurationIdsRef.current.add(current.id);
        updateTrack({ ...current, duration: d });
      }
    };
    const onEnded = () => {
      // « Repeter la file » sur une file d'une seule piste revient a repeter
      // la piste : l'index ne changerait pas, la source non plus, et la
      // lecture s'arreterait.
      if (repeat === 'one' || (repeat === 'all' && queue.length === 1)) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }
      goNext(true);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onError = () => {
      if (audio.getAttribute('src')) {
        toast(`Lecture impossible : ${current?.name || 'piste inconnue'}`, 'err');
        setPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onDuration);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onDuration);
      audio.removeEventListener('durationchange', onDuration);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, [current, repeat, queue.length, goNext, updateTrack, toast]);

  /* ---------- commandes ---------- */
  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    audio.play().catch((err) => {
      console.warn('[audio] lecture refusée', err);
      toast('La lecture automatique a été refusée sur cet appareil.', 'err');
    });
  }, [current, toast]);

  const pause = useCallback(() => audioRef.current?.pause(), []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !current) return;
    if (audio.paused) play();
    else audio.pause();
  }, [current, play]);

  const seek = useCallback((seconds) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, seconds));
    setPosition(audio.currentTime);
  }, []);

  /** Demarre une file de lecture. `startId` choisit la piste de depart. */
  const playQueue = useCallback(
    (trackIds, { startId = null, label = 'Toutes les pistes' } = {}) => {
      const ids = trackIds.filter((id) => trackById.has(id));
      if (!ids.length) {
        toast('Aucune piste jouable dans cette sélection.', 'err');
        return;
      }
      const start = startId ? Math.max(0, ids.indexOf(startId)) : 0;
      const chosenId = ids[start];
      playedIdsRef.current = new Set([chosenId]);
      setQueue(ids);
      setQueueLabel(label);
      setIndex(start);
      setPlaying(true);
      // Si la meme piste est deja chargee et en pause, on la relance ici ;
      // sinon l'effet de changement de source s'en charge sans double appel.
      if (chosenId === currentId && audioRef.current?.paused) {
        audioRef.current.play().catch(() => {});
      }
    },
    [trackById, currentId, toast]
  );

  // Une piste supprimee doit sortir de la file. L'index est recalcule pour
  // rester sur la piste en cours : supprimer une piste placee avant elle
  // faisait sinon sauter la lecture a une autre piste, voire l'arretait
  // (et masquait le lecteur) quand la piste en cours etait la derniere.
  useEffect(() => {
    if (queue.every((id) => trackById.has(id))) return;
    const kept = queue.filter((id) => trackById.has(id));
    const stillThere = kept.indexOf(currentId);
    setQueue(kept);
    if (!kept.length) {
      setIndex(-1);
      setPlaying(false);
    } else if (stillThere >= 0) {
      setIndex(stillThere);
    } else if (index >= 0) {
      setIndex(Math.min(index, kept.length - 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackById]);

  /* ---------- Media Session (ecran de verrouillage) ---------- */
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (!current) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.name,
      artist: queueLabel,
      album: 'Omni-Grimoire',
      // BASE_URL, et non un chemin absolu : l'application peut etre servie
      // depuis un sous-repertoire (GitHub Pages).
      artwork: [
        { src: `${import.meta.env.BASE_URL}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${import.meta.env.BASE_URL}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
      ],
    });
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';

    const handlers = [
      ['play', () => play()],
      ['pause', () => pause()],
      ['nexttrack', () => goNext(false)],
      ['previoustrack', () => goPrev()],
      ['seekto', (e) => e.seekTime != null && seek(e.seekTime)],
    ];
    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        /* action non supportee */
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          /* ignore */
        }
      }
    };
  }, [current, playing, queueLabel, play, pause, goNext, goPrev, seek]);

  const value = useMemo(
    () => ({
      current,
      queue,
      queueLabel,
      index,
      playing,
      volume,
      setVolume,
      shuffle,
      toggleShuffle,
      repeat,
      cycleRepeat,
      play,
      pause,
      togglePlay,
      next: () => goNext(false),
      prev: goPrev,
      seek,
      playQueue,
      stop: () => {
        pause();
        setPlaying(false);
        setIndex(-1);
        setQueue([]);
      },
    }),
    [
      current, queue, queueLabel, index, playing, volume, setVolume,
      shuffle, toggleShuffle, repeat, cycleRepeat, play, pause, togglePlay, goNext, goPrev,
      seek, playQueue,
    ]
  );

  const timeValue = useMemo(() => ({ position, duration }), [position, duration]);

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={timeValue}>{children}</PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
}
