'use client';

import { useState, useEffect } from 'react';
import { X, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { BrollClip } from '@/app/api/broll-library/route';

interface BrollPickerProps {
  onSelect: (clip: BrollClip) => void;
  onClose: () => void;
}

export function BrollPicker({ onSelect, onClose }: BrollPickerProps) {
  const [clips, setClips] = useState<BrollClip[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [hoveredClip, setHoveredClip] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/broll-library')
      .then(r => r.json())
      .then(d => setClips(d.clips || []))
      .catch(() => setClips([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = clips.filter(c => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.filename.toLowerCase().includes(q) ||
      c.primarySubject.toLowerCase().includes(q) ||
      c.shotCategory.toLowerCase().includes(q) ||
      c.scriptKeywords.some(k => k.toLowerCase().includes(q)) ||
      c.narrativeBeats.some(b => b.toLowerCase().includes(q))
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-bold text-lg">Choose B-roll Clip</h2>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search */}
        <div className="px-5 py-3 border-b border-gray-100">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by subject, keyword, beat..."
              className="pl-9"
              autoFocus
            />
          </div>
          <p className="text-xs text-gray-400 mt-1.5">{filtered.length} clips</p>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
              Loading clips...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
              No clips match your search.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {filtered.map(clip => (
                <button
                  key={clip.filename}
                  type="button"
                  onClick={() => onSelect(clip)}
                  onMouseEnter={() => setHoveredClip(clip.filename)}
                  onMouseLeave={() => setHoveredClip(null)}
                  className="group rounded-xl overflow-hidden border-2 border-transparent hover:border-black transition-all text-left"
                >
                  <div className="relative aspect-video bg-gray-100">
                    <video
                      src={clip.publicPath}
                      muted
                      loop
                      playsInline
                      autoPlay={hoveredClip === clip.filename}
                      className="w-full h-full object-cover"
                    />
                    {!clip.hasMetadata && (
                      <span className="absolute top-1 right-1 bg-yellow-400 text-yellow-900 text-xs font-medium px-1 py-0.5 rounded leading-none">
                        no meta
                      </span>
                    )}
                  </div>
                  <div className="px-2 py-1.5 bg-white">
                    <p className="text-xs font-medium text-gray-800 truncate leading-tight">
                      {clip.primarySubject || clip.filename.replace('.mp4', '').replace(/-/g, ' ')}
                    </p>
                    <p className="text-xs text-gray-400 truncate">{clip.shotCategory}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
