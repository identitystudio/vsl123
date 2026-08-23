'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useProject } from '@/hooks/use-project';
import type { BrollClip } from '@/app/api/broll-library/route';

// ── Types ──────────────────────────────────────────────────────────────────────

type WordFormat = { bold?: boolean; underline?: boolean; red?: boolean };

type ReviewSlide = {
  id: string;
  text: string;
  mode: 'TEXT' | 'SPLIT' | 'VISUAL';
  media?: {
    filename: string;
    publicPath: string;
    shotCategory?: string;
    primarySubject?: string;
    matchReason?: string;
    suggestedGrokPrompt?: string;
    embeddingDescription?: string;
    scriptKeywords?: string[];
    narrativeBeats?: string[];
    semanticSynonyms?: string[];
    matchStrengthTerms?: string[];
  };
  duration: number;
  formatting: Record<number, WordFormat>;
};

const REVIEW_SLIDES_STORAGE_KEY = 'vsl123:review-slides:generated';

// ── Demo fallback ──────────────────────────────────────────────────────────────

const DEMO: ReviewSlide[] = [
  { id: '1', text: "Imagine waking up one morning and not being able to see your grandchildren's faces.", mode: 'TEXT', duration: 5, formatting: {} },
  { id: '2', text: 'Macular degeneration affects over 11 million Americans — and that number is growing every year.', mode: 'SPLIT', duration: 6, formatting: {} },
  { id: '3', text: 'But what if the real cause has nothing to do with your genes?', mode: 'TEXT', duration: 4, formatting: {} },
  { id: '4', text: 'A natural protocol discovered in a remote Himalayan village is now changing everything.', mode: 'SPLIT', duration: 5, formatting: {} },
  { id: '5', text: 'Click below to watch the full presentation before it gets taken down.', mode: 'TEXT', duration: 4, formatting: {} },
];

// ── Scoring engine ─────────────────────────────────────────────────────────────
//
// Weights:
//   match_strength_terms  +4  — metadata author's explicit strongest-intent signal
//   script_keywords       +3  — exact phrase the scriptwriter uses
//   semantic_synonyms     +2  — paraphrase matches
//   narrative_beats       +2  — beat tags (invitation, tension, revelation…)
//   primary_subject words +1  — noun overlap, tokens > 3 chars only
//   embedding_description +1  — word overlap, capped at 5 (verbosity guard)
//
// Rules:
//   - All tokens compared must be > 3 characters (blocks "see"→"disease" false hits)
//   - Multi-word phrases from metadata are matched whole (substring) before word-filter
//   - Minimum score threshold: 3 — anything below is treated as no match
//   - Tie-break: more match_strength_terms hits → then more script_keywords hits

const MIN_SCORE = 3;
const MAX_DESC_HITS = 5;
const MIN_WORD_LEN = 4; // exclusive: word.length > MIN_WORD_LEN (i.e. >= 5 chars for single words)

type ScoreDetail = { score: number; strengthHits: number; kwHits: number };

function scoreClip(slideText: string, clip: BrollClip): ScoreDetail {
  const text = slideText.toLowerCase();
  let score = 0;
  let strengthHits = 0;
  let kwHits = 0;

  // Multi-word phrases matched whole — no length filter (phrase context guards false positives)
  for (const term of clip.matchStrengthTerms) {
    const t = term.toLowerCase();
    if (t.length > MIN_WORD_LEN && text.includes(t)) { score += 4; strengthHits++; }
  }
  for (const kw of clip.scriptKeywords) {
    const k = kw.toLowerCase();
    if (k.length > MIN_WORD_LEN && text.includes(k)) { score += 3; kwHits++; }
  }
  for (const syn of clip.semanticSynonyms) {
    const s = syn.toLowerCase();
    if (s.length > MIN_WORD_LEN && text.includes(s)) score += 2;
  }

  // Single-word beat tags — require length > MIN_WORD_LEN to avoid short noise
  for (const beat of clip.narrativeBeats) {
    const b = beat.toLowerCase().trim();
    if (b.length > MIN_WORD_LEN && text.includes(b)) score += 2;
  }

  // Subject word overlap — split and filter short tokens
  const subjectWords = clip.primarySubject.toLowerCase().split(/\s+/).filter(w => w.length > MIN_WORD_LEN);
  for (const w of subjectWords) {
    if (text.includes(w)) score += 1;
  }

  // Description word overlap — split, filter short, cap hits
  const descWords = clip.embeddingDescription.toLowerCase().split(/\s+/).filter(w => w.length > MIN_WORD_LEN);
  let descHits = 0;
  for (const w of descWords) {
    if (text.includes(w)) { score += 1; descHits++; }
    if (descHits >= MAX_DESC_HITS) break;
  }

  return { score, strengthHits, kwHits };
}

type MatchResult = { clip: BrollClip; score: number; strengthHits: number; kwHits: number };

function rankClips(slideText: string, clips: BrollClip[], minScore = MIN_SCORE): MatchResult[] {
  const results: MatchResult[] = [];
  for (const clip of clips) {
    const { score, strengthHits, kwHits } = scoreClip(slideText, clip);
    if (score >= minScore) {
      results.push({ clip, score, strengthHits, kwHits });
    }
  }
  // Sort: score desc → strengthHits desc → kwHits desc (deterministic tie-break)
  results.sort((a, b) =>
    b.score - a.score ||
    b.strengthHits - a.strengthHits ||
    b.kwHits - a.kwHits
  );
  return results;
}

function findBestMatch(slideText: string, clips: BrollClip[], exclude?: Set<string>): MatchResult | null {
  const ranked = rankClips(slideText, clips);
  if (process.env.NODE_ENV === 'development') {
    console.log('[broll-match] top 3 candidates:', ranked.slice(0, 3).map(r => `${r.clip.filename} score=${r.score} (str=${r.strengthHits} kw=${r.kwHits})`));
  }
  if (!exclude) return ranked[0] ?? null;
  return ranked.find(r => !exclude.has(r.clip.filename)) ?? null;
}

function findTopScoredClip(slideText: string, clips: BrollClip[], exclude?: Set<string>): MatchResult | null {
  const ranked = rankClips(slideText, clips, 0);
  if (!exclude) return ranked[0] ?? null;
  return ranked.find(r => !exclude.has(r.clip.filename)) ?? null;
}

function clipToMedia(clip: BrollClip, matchReason?: string): NonNullable<ReviewSlide['media']> {
  return {
    filename: clip.filename,
    publicPath: clip.publicPath,
    shotCategory: clip.shotCategory,
    primarySubject: clip.primarySubject,
    matchReason,
    embeddingDescription: clip.embeddingDescription,
    scriptKeywords: clip.scriptKeywords,
    narrativeBeats: clip.narrativeBeats,
    semanticSynonyms: clip.semanticSynonyms,
    matchStrengthTerms: clip.matchStrengthTerms,
  };
}

function buildBrollPrompt(slide: ReviewSlide): string {
  if (!slide.media) return '';

  const media = slide.media;
  const parts = [
    media.suggestedGrokPrompt ? `Grok prompt: ${media.suggestedGrokPrompt}` : null,
    `Matched clip: ${media.filename}`,
    media.primarySubject ? `Subject: ${media.primarySubject}` : null,
    media.shotCategory ? `Category: ${media.shotCategory}` : null,
    media.matchReason ? `Match reason: ${media.matchReason}` : null,
    media.embeddingDescription ? `Description: ${media.embeddingDescription}` : null,
    media.scriptKeywords?.length ? `Keywords: ${media.scriptKeywords.join(', ')}` : null,
    media.narrativeBeats?.length ? `Narrative beats: ${media.narrativeBeats.join(', ')}` : null,
  ];

  return parts.filter(Boolean).join('\n');
}

// ── Word helpers ───────────────────────────────────────────────────────────────

function tokenize(text: string): string[] {
  return text.split(/(\s+)/);
}

function isReviewSlide(value: unknown): value is ReviewSlide {
  if (!value || typeof value !== 'object') return false;

  const slide = value as Partial<ReviewSlide>;
  return (
    typeof slide.id === 'string' &&
    typeof slide.text === 'string' &&
    (slide.mode === 'TEXT' || slide.mode === 'SPLIT' || slide.mode === 'VISUAL') &&
    typeof slide.duration === 'number'
  );
}

function getStoredReviewSlides(): ReviewSlide[] | null {
  try {
    const raw = localStorage.getItem(REVIEW_SLIDES_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as { slides?: unknown };
    if (!Array.isArray(parsed.slides)) return null;

    const slides = parsed.slides.filter(isReviewSlide).map((slide) => ({
      ...slide,
      formatting: slide.formatting ?? {},
    }));

    return slides.length > 0 ? slides : null;
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.error('[review-slides] failed to read generated slides:', error);
    }
    return null;
  }
}

// ── Canvas: TEXT mode ──────────────────────────────────────────────────────────

function TextCanvas({
  slide,
  selectedWord,
  onWordClick,
}: {
  slide: ReviewSlide;
  selectedWord: number | null;
  onWordClick: (wordIdx: number) => void;
}) {
  const tokens = tokenize(slide.text);
  let wordIdx = 0;
  return (
    <div className="absolute inset-0 bg-white flex items-center justify-center px-12">
      <p className="text-center leading-snug" style={{ fontSize: 'clamp(18px, 3.2vw, 52px)', fontFamily: 'sans-serif' }}>
        {tokens.map((tok, i) => {
          if (/^\s+$/.test(tok)) return tok;
          const wi = wordIdx++;
          const fmt = slide.formatting[wi] || {};
          return (
            <span key={i} onClick={() => onWordClick(wi)}
              className="cursor-pointer rounded transition-colors hover:bg-gray-100"
              style={{ fontWeight: fmt.bold ? 700 : 400, textDecoration: fmt.underline ? 'underline' : 'none', color: fmt.red ? '#dc2626' : '#111827', outline: selectedWord === wi ? '2px solid #6366f1' : 'none', outlineOffset: 2 }}>
              {tok}
            </span>
          );
        })}
      </p>
    </div>
  );
}

// ── Canvas: SPLIT mode ─────────────────────────────────────────────────────────

function SplitCanvas({
  slide,
  selectedWord,
  onWordClick,
}: {
  slide: ReviewSlide;
  selectedWord: number | null;
  onWordClick: (wordIdx: number) => void;
}) {
  const tokens = tokenize(slide.text);
  let wordIdx = 0;
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="bg-white flex items-center justify-center px-8" style={{ height: '45%' }}>
        <p className="text-center leading-snug" style={{ fontSize: 'clamp(14px, 2.4vw, 38px)', fontFamily: 'sans-serif' }}>
          {tokens.map((tok, i) => {
            if (/^\s+$/.test(tok)) return tok;
            const wi = wordIdx++;
            const fmt = slide.formatting[wi] || {};
            return (
              <span key={i} onClick={() => onWordClick(wi)}
                className="cursor-pointer rounded transition-colors hover:bg-gray-100"
                style={{ fontWeight: fmt.bold ? 700 : 400, textDecoration: fmt.underline ? 'underline' : 'none', color: fmt.red ? '#dc2626' : '#111827', outline: selectedWord === wi ? '2px solid #6366f1' : 'none', outlineOffset: 2 }}>
                {tok}
              </span>
            );
          })}
        </p>
      </div>
      <div className="flex-1 bg-gray-200 relative overflow-hidden">
        {slide.media ? (
          <video key={slide.media.publicPath} src={slide.media.publicPath} autoPlay muted loop playsInline className="w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="text-gray-400 text-sm">No media — pick a clip →</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Canvas: VISUAL mode ────────────────────────────────────────────────────────

function VisualCanvas({ slide }: { slide: ReviewSlide }) {
  return (
    <div className="absolute inset-0 bg-black">
      {slide.media ? (
        <video key={slide.media.publicPath} src={slide.media.publicPath} autoPlay muted loop playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-gray-500 text-sm">No media — pick a clip →</p>
        </div>
      )}
    </div>
  );
}

// ── Slide thumbnail (left panel) ───────────────────────────────────────────────

function SlideThumbnail({ slide, index, active, onClick }: { slide: ReviewSlide; index: number; active: boolean; onClick: () => void; }) {
  const modeColor: Record<ReviewSlide['mode'], string> = {
    TEXT: 'bg-gray-200 text-gray-600',
    SPLIT: 'bg-blue-100 text-blue-700',
    VISUAL: 'bg-purple-100 text-purple-700',
  };
  return (
    <button type="button" onClick={onClick}
      className={`w-full text-left rounded-lg overflow-hidden border-2 transition-all mb-2 ${active ? 'border-black' : 'border-transparent hover:border-gray-300'}`}>
      <div className="relative w-full bg-gray-100" style={{ paddingBottom: '56.25%' }}>
        <div className="absolute inset-0">
          {slide.mode === 'VISUAL' && slide.media ? (
            <video src={slide.media.publicPath} muted loop playsInline className="w-full h-full object-cover" />
          ) : slide.mode === 'SPLIT' && slide.media ? (
            <div className="absolute inset-0 flex flex-col">
              <div className="bg-white flex-1 flex items-center justify-center px-1">
                <p className="text-gray-700 text-center" style={{ fontSize: 6, lineHeight: 1.2 }}>
                  {slide.text.length > 60 ? slide.text.slice(0, 60) + '…' : slide.text}
                </p>
              </div>
              <div className="flex-1 overflow-hidden">
                <video src={slide.media.publicPath} muted loop playsInline className="w-full h-full object-cover" />
              </div>
            </div>
          ) : (
            <div className="absolute inset-0 bg-white flex items-center justify-center px-1">
              <p className="text-gray-700 text-center" style={{ fontSize: 6, lineHeight: 1.2 }}>
                {slide.text.length > 80 ? slide.text.slice(0, 80) + '…' : slide.text}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="px-2 py-1.5 bg-white flex items-center gap-1.5">
        <span className="text-xs text-gray-400 font-mono w-4">{index + 1}</span>
        <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${modeColor[slide.mode]}`}>{slide.mode}</span>
        {slide.media && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-green-400 flex-shrink-0" title="Has media" />}
      </div>
    </button>
  );
}

// ── Media picker ───────────────────────────────────────────────────────────────

function MediaPicker({ clips, onSelect }: { clips: BrollClip[]; onSelect: (clip: BrollClip) => void; }) {
  const [search, setSearch] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);

  const filtered = clips.filter(c => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.primarySubject.toLowerCase().includes(q) ||
      c.shotCategory.toLowerCase().includes(q) ||
      c.scriptKeywords.some(k => k.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex flex-col gap-2">
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search clips…"
        className="w-full text-xs border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-black/10" />
      {filtered.length === 0 ? (
        <p className="text-xs text-gray-400 py-4 text-center">No matches</p>
      ) : (
        <div className="grid grid-cols-2 gap-1.5 max-h-72 overflow-y-auto">
          {filtered.map(clip => (
            <button key={clip.filename} type="button" onClick={() => onSelect(clip)}
              onMouseEnter={() => setHovered(clip.filename)} onMouseLeave={() => setHovered(null)}
              className="rounded-lg overflow-hidden border-2 border-transparent hover:border-black transition-all text-left">
              <div className="relative bg-gray-100" style={{ paddingBottom: '56.25%' }}>
                <video src={clip.publicPath} muted loop playsInline autoPlay={hovered === clip.filename}
                  className="absolute inset-0 w-full h-full object-cover" />
                {!clip.hasMetadata && (
                  <span className="absolute top-0.5 right-0.5 bg-yellow-400 text-yellow-900 font-medium rounded leading-none" style={{ fontSize: 8, padding: '1px 3px' }}>
                    no meta
                  </span>
                )}
              </div>
              <div className="px-1 py-1 bg-white">
                <p className="text-gray-700 truncate leading-tight" style={{ fontSize: 10 }}>
                  {clip.primarySubject || clip.filename.replace('.mp4', '').replace(/-/g, ' ')}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────

function ReviewSlidesInner() {
  const searchParams = useSearchParams();
  const projectId = searchParams.get('projectId') || '';
  const shouldUseGeneratedSlides = searchParams.get('source') === 'script-input';

  const { data: project, isLoading } = useProject(projectId);

  const [slides, setSlides] = useState<ReviewSlide[]>([]);
  const [generatedSlides, setGeneratedSlides] = useState<ReviewSlide[] | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedWord, setSelectedWord] = useState<number | null>(null);
  const [showMediaPicker, setShowMediaPicker] = useState(false);

  // Clip library — loaded once, shared by scorer + picker
  const [clips, setClips] = useState<BrollClip[]>([]);
  const [clipsLoading, setClipsLoading] = useState(true);
  const [clipsError, setClipsError] = useState<string | null>(null);
  const [matchAllFeedback, setMatchAllFeedback] = useState<string | null>(null);

  useEffect(() => {
    // clipsLoading starts true and clipsError starts null, so no sync reset needed here
    fetch('/api/broll-library', { cache: 'no-store' })
      .then((r) => {
        if (process.env.NODE_ENV === 'development') {
          console.log('[broll-library] fetch status:', r.status);
        }
        if (!r.ok) throw new Error(`Failed to load B-roll library (${r.status})`);
        return r.json();
      })
      .then((d) => {
        const loadedClips = d.clips || [];
        setClips(loadedClips);
        setClipsError(null);
        if (process.env.NODE_ENV === 'development') {
          console.log('[broll-library] clips loaded:', loadedClips.length, d._stats);
        }
      })
      .catch((error) => {
        if (process.env.NODE_ENV === 'development') {
          console.error('[broll-library] fetch failed:', error);
        }
        setClips([]);
        setClipsError(error instanceof Error ? error.message : 'Failed to load B-roll library');
      })
      .finally(() => setClipsLoading(false));
  }, []);

  useEffect(() => {
    if (!shouldUseGeneratedSlides) return;

    const storedSlides = getStoredReviewSlides();
    // localStorage is client-only; hydrating here post-mount avoids SSR/hydration mismatch
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGeneratedSlides(storedSlides);

    if (process.env.NODE_ENV === 'development') {
      console.log('[review-slides] generated slides loaded:', storedSlides?.length ?? 0);
    }
  }, [shouldUseGeneratedSlides]);

  // Init slides from project or demo
  useEffect(() => {
    if (shouldUseGeneratedSlides) {
      // slides seed from async-loaded sources (localStorage/project fetch), so init must follow those effects
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlides(generatedSlides ?? DEMO);
      setActiveIdx(0);
      return;
    }
    if (!projectId) { setSlides(DEMO); return; }
    if (!project) return;
    const mapped: ReviewSlide[] = (project.slides || []).map((s) => ({
      id: s.id,
      text: s.fullScriptText || '',
      mode: 'TEXT' as const,
      media: s.videoClip
        ? {
            filename: s.videoClip.filename,
            publicPath: s.videoClip.publicPath,
            shotCategory: s.videoClip.shotCategory,
            primarySubject: s.videoClip.primarySubject,
            matchReason: s.videoClip.matchReason,
            suggestedGrokPrompt: s.videoClip.suggestedGrokPrompt,
          }
        : undefined,
      duration: 5,
      formatting: {},
    }));
    setSlides(mapped.length > 0 ? mapped : DEMO);
  }, [generatedSlides, project, projectId, shouldUseGeneratedSlides]);

  const activeSlide = slides[activeIdx];

  const updateSlide = useCallback(
    (idx: number, patch: Partial<ReviewSlide>) => {
      setSlides(prev => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
    }, []
  );

  const setMode = (mode: ReviewSlide['mode']) => {
    updateSlide(activeIdx, { mode });
    setSelectedWord(null);
  };

  const toggleWordFmt = (key: keyof WordFormat) => {
    if (selectedWord === null) return;
    setSlides(prev => prev.map((s, i) => {
      if (i !== activeIdx) return s;
      const existing = s.formatting[selectedWord] || {};
      return { ...s, formatting: { ...s.formatting, [selectedWord]: { ...existing, [key]: !existing[key] } } };
    }));
  };

  const clearWordFmt = () => {
    if (selectedWord === null) return;
    setSlides(prev => prev.map((s, i) => {
      if (i !== activeIdx) return s;
      const f = { ...s.formatting };
      delete f[selectedWord];
      return { ...s, formatting: f };
    }));
    setSelectedWord(null);
  };

  const assignMedia = (clip: BrollClip) => {
    updateSlide(activeIdx, { media: clipToMedia(clip, 'Manually selected from B-roll library') });
    setShowMediaPicker(false);
  };

  const removeMedia = () => updateSlide(activeIdx, { media: undefined });

  // ── Best Match (current slide) ─────────────────────────────────────────────
  const [lastMatchScore, setLastMatchScore] = useState<number | null>(null);

  const applyBestMatch = () => {
    if (!activeSlide || clips.length === 0) return;
    const result = findBestMatch(activeSlide.text, clips);
    if (!result) {
      setLastMatchScore(0);
      return;
    }
    updateSlide(activeIdx, { media: clipToMedia(result.clip, `Local metadata match score ${result.score}`) });
    setLastMatchScore(result.score);
    setShowMediaPicker(false);
  };

  // ── Match All Slides ───────────────────────────────────────────────────────
  // Each clip used at most MAX_CLIP_USES times across all slides.
  const MAX_CLIP_USES = 2;
  const [matchingAll, setMatchingAll] = useState(false);

  const matchAllSlides = () => {
    if (process.env.NODE_ENV === 'development') {
      console.log('[broll-match] Match All clicked:', {
        slides: slides.length,
        clips: clips.length,
        clipsLoading,
        clipsError,
      });
    }
    if (clipsLoading) {
      setMatchAllFeedback('B-roll clips still loading');
      return;
    }
    if (clips.length === 0) {
      setMatchAllFeedback(clipsError ? 'B-roll clips failed to load' : 'No B-roll clips loaded');
      return;
    }

    setMatchingAll(true);
    const usageCount = new Map<string, number>();
    const exhausted = new Set<string>();
    let matchedCount = 0;

    const nextSlides = slides.map((s, index) => {
      // Build exclude set from clips that hit the usage cap
      const result = findBestMatch(s.text, clips, exhausted);
      const topScored = result ?? findTopScoredClip(s.text, clips, exhausted);

      if (process.env.NODE_ENV === 'development') {
        console.log(
          `[broll-match] slide ${index + 1}: score=${topScored?.score ?? 0} selected=${result?.clip.filename ?? 'none'}`
        );
      }

      if (!result) return s;
      const uses = (usageCount.get(result.clip.filename) ?? 0) + 1;
      usageCount.set(result.clip.filename, uses);
      if (uses >= MAX_CLIP_USES) exhausted.add(result.clip.filename);
      matchedCount += 1;
      return { ...s, media: clipToMedia(result.clip, `Local metadata match score ${result.score}`) };
    });

    setSlides(nextSlides);
    setMatchAllFeedback(matchedCount > 0 ? `Matched ${matchedCount} of ${slides.length} slides` : 'No matches found');
    setMatchingAll(false);
  };

  const downloadScriptSegments = () => {
    let currentTime = 0;
    const segments = slides.map((slide, index) => {
      const start = currentTime;
      const duration = Number.isFinite(slide.duration) ? slide.duration : 0;
      const end = start + duration;
      currentTime = end;

      return {
        segment_id: index + 1,
        text: slide.text,
        topic: '',
        emotion: '',
        creative_function: slide.mode.toLowerCase() as Lowercase<ReviewSlide['mode']>,
        keywords: [],
        testimonial_candidate: false,
        source_basis: [],
        broll_prompt: buildBrollPrompt(slide),
        estimated_start: start,
        estimated_end: end,
      };
    });

    const exportPayload = {
      project_name: projectId || 'review-slides-export',
      script_title: projectId || 'Review Slides Export',
      avatar: '',
      segments,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'script_segments.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading && projectId) {
    return <div className="h-screen flex items-center justify-center text-gray-400 text-sm">Loading project…</div>;
  }
  if (slides.length === 0) return null;

  const selectedFmt = selectedWord !== null ? activeSlide.formatting[selectedWord] || {} : {};

  return (
    <div className="h-screen bg-gray-50 flex overflow-hidden select-none">

      {/* ── Left: Slide list ─────────────────────────────────────────────── */}
      <div className="w-52 flex-shrink-0 border-r border-gray-200 bg-white overflow-y-auto p-3">
        <div className="flex items-center justify-between mb-3 px-1">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Slides</p>
          <button type="button" onClick={matchAllSlides} disabled={clipsLoading || matchingAll}
            title="Auto-match best B-roll clip to every slide"
            className="text-xs px-2 py-0.5 rounded-md bg-black text-white font-medium disabled:opacity-40 hover:bg-gray-800 transition-colors">
            {matchingAll ? '…' : 'Match All'}
          </button>
        </div>
        {matchAllFeedback && (
          <p className="text-xs text-gray-500 mb-3 px-1">{matchAllFeedback}</p>
        )}
        {slides.map((s, i) => (
          <SlideThumbnail key={s.id} slide={s} index={i} active={i === activeIdx}
            onClick={() => { setActiveIdx(i); setSelectedWord(null); setLastMatchScore(null); }} />
        ))}
      </div>

      {/* ── Center: 16:9 canvas ──────────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center p-6 bg-gray-100 min-w-0">
        <div className="relative w-full shadow-2xl rounded-sm overflow-hidden" style={{ maxWidth: '100%', aspectRatio: '16/9' }}>
          {activeSlide.mode === 'TEXT' && (
            <TextCanvas slide={activeSlide} selectedWord={selectedWord}
              onWordClick={wi => setSelectedWord(wi === selectedWord ? null : wi)} />
          )}
          {activeSlide.mode === 'SPLIT' && (
            <SplitCanvas slide={activeSlide} selectedWord={selectedWord}
              onWordClick={wi => setSelectedWord(wi === selectedWord ? null : wi)} />
          )}
          {activeSlide.mode === 'VISUAL' && <VisualCanvas slide={activeSlide} />}
        </div>
      </div>

      {/* ── Right: Controls ──────────────────────────────────────────────── */}
      <div className="w-72 flex-shrink-0 border-l border-gray-200 bg-white overflow-y-auto flex flex-col">
        <div className="p-4 space-y-5">

          {/* Mode */}
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Mode</p>
            <div className="flex rounded-lg overflow-hidden border border-gray-200 text-sm">
              {(['TEXT', 'SPLIT', 'VISUAL'] as const).map(m => (
                <button key={m} type="button" onClick={() => setMode(m)}
                  className={`flex-1 py-2 font-medium transition-colors ${activeSlide.mode === m ? 'bg-black text-white' : 'bg-white text-gray-500 hover:bg-gray-50'}`}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Text tools */}
          {activeSlide.mode !== 'VISUAL' && (
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
                Text — click a word first
              </p>
              <div className="flex gap-2 flex-wrap">
                <button type="button" onClick={() => toggleWordFmt('bold')} disabled={selectedWord === null}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold border transition-all disabled:opacity-30 disabled:cursor-not-allowed ${selectedFmt.bold ? 'bg-black text-white border-black' : 'border-gray-200 hover:border-gray-400'}`}>
                  B
                </button>
                <button type="button" onClick={() => toggleWordFmt('underline')} disabled={selectedWord === null}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium border underline transition-all disabled:opacity-30 disabled:cursor-not-allowed ${selectedFmt.underline ? 'bg-black text-white border-black' : 'border-gray-200 hover:border-gray-400'}`}>
                  U
                </button>
                <button type="button" onClick={() => toggleWordFmt('red')} disabled={selectedWord === null}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all disabled:opacity-30 disabled:cursor-not-allowed ${selectedFmt.red ? 'bg-red-600 text-white border-red-600' : 'border-gray-200 hover:border-gray-400 text-red-600'}`}>
                  Red
                </button>
                {selectedWord !== null && (
                  <button type="button" onClick={clearWordFmt}
                    className="px-3 py-1.5 rounded-lg text-sm border border-gray-200 text-gray-400 hover:border-gray-400 transition-all">
                    Clear
                  </button>
                )}
              </div>
              {selectedWord !== null && (
                <p className="text-xs text-gray-400 mt-1.5">Word {selectedWord + 1} selected</p>
              )}
            </div>
          )}

          {/* Media */}
          {activeSlide.mode !== 'TEXT' && (
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Media</p>

              {/* Best Match button */}
              <button type="button" onClick={applyBestMatch} disabled={clipsLoading || clips.length === 0}
                className="w-full mb-2 text-xs border border-gray-900 rounded-lg py-1.5 font-medium hover:bg-gray-900 hover:text-white transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                {clipsLoading ? 'Loading clips…' : '⚡ Best Match'}
              </button>

              {/* Match score feedback */}
              {lastMatchScore !== null && (
                <p className={`text-xs mb-2 ${lastMatchScore === 0 ? 'text-gray-400' : 'text-green-600'}`}>
                  {lastMatchScore === 0
                    ? 'No match found for this slide text'
                    : `Matched — score ${lastMatchScore} · ${activeSlide.media?.filename.replace('.mp4', '').replace(/-/g, ' ')}`}
                </p>
              )}

              {activeSlide.media ? (
                <div className="space-y-2">
                  <div className="rounded-lg overflow-hidden border border-gray-200 relative bg-gray-100" style={{ paddingBottom: '56.25%' }}>
                    <video key={activeSlide.media.publicPath} src={activeSlide.media.publicPath}
                      autoPlay muted loop playsInline className="absolute inset-0 w-full h-full object-cover" />
                  </div>
                  <p className="text-xs text-gray-500 truncate">
                    {activeSlide.media.filename.replace('.mp4', '').replace(/-/g, ' ')}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setShowMediaPicker(v => !v)}
                      className="flex-1 text-xs border border-gray-200 rounded-lg py-1.5 hover:border-gray-400 transition-colors">
                      Change
                    </button>
                    <button type="button" onClick={removeMedia}
                      className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 text-red-500 hover:border-red-300 transition-colors">
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setShowMediaPicker(v => !v)}
                  className="w-full text-xs border-2 border-dashed border-gray-200 rounded-lg py-4 text-gray-400 hover:border-gray-400 hover:text-gray-600 transition-colors">
                  + Pick a clip
                </button>
              )}

              {showMediaPicker && (
                <div className="mt-3">
                  <MediaPicker clips={clips} onSelect={assignMedia} />
                </div>
              )}
            </div>
          )}

          {/* Duration */}
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Duration (sec)</p>
            <input type="number" min={1} max={30} value={activeSlide.duration}
              onChange={e => updateSlide(activeIdx, { duration: Math.max(1, Number(e.target.value)) })}
              className="w-20 text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-black/10" />
          </div>

          {/* Export */}
          <div>
            <button type="button" onClick={downloadScriptSegments}
              className="w-full text-xs border border-gray-900 rounded-lg py-2 font-medium bg-black text-white hover:bg-gray-800 transition-colors">
              Download script_segments.json
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}

export default function ReviewSlidesPage() {
  return (
    <Suspense fallback={<div className="h-screen flex items-center justify-center text-gray-400 text-sm">Loading…</div>}>
      <ReviewSlidesInner />
    </Suspense>
  );
}
