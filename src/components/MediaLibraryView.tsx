import React, { useEffect, useState } from 'react';
import { Check, Copy, Upload } from 'lucide-react';
import { ProductImage } from './ProductImage';

interface MediaItem {
  id: string;
  url: string;
  alt: string;
  productId: string | null;
  productTitle: string | null;
  source: 'upload' | 'catalog' | 'external';
}

export const MediaLibraryView: React.FC = () => {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMedia = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/media');
      const data = await res.json();
      setMedia(data.media || []);
    } catch {
      setError('Failed to load media library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMedia();
  }, []);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/uploads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, filename: file.name }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Upload failed.');
        }
      }
      await loadMedia();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleCopy = async (url: string) => {
    const fullUrl = url.startsWith('http') ? url : `${window.location.origin}${url}`;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">
            Store Media Library
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            All product photography and uploaded assets served from your backend for KCross India Beauty Store
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0">
          <Upload className="w-3.5 h-3.5" />
          <span>{uploading ? 'Uploading...' : 'Upload Media Asset'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={handleUpload}
            className="sr-only"
          />
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="aspect-[4/3] bg-stone-200/60 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : media.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-lg p-12 text-center text-xs text-stone-500">
          No images stored yet. Upload an image above to add it to your backend library.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {media.map((item) => (
            <div
              key={item.id}
              className="bg-white border border-stone-200 rounded-lg overflow-hidden flex flex-col"
            >
              <div className="aspect-[4/3] bg-stone-100">
                <ProductImage src={item.url} alt={item.alt} />
              </div>
              <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-zinc-900 line-clamp-1">
                    {item.productTitle || item.alt}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-500">
                    <span className="capitalize">{item.source} asset</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono truncate">{item.url}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(item.url)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-md transition-colors"
                >
                  {copiedUrl === item.url ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Copied Asset URL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Asset URL</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
