import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Link2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Product, ProductImage, ProductStatus } from '../types/store';
import {
  calculateDiscountPercent,
  calculateMargin,
  calculateTaxBreakdown,
  formatINR,
  slugifyHandle,
  validateProductInput,
} from '../utils/pricing';
import { ProductImage as ResilientImage } from './ProductImage';

interface ProductEditorModalProps {
  isOpen: boolean;
  product: Product | null;
  onClose: () => void;
  onSave: (payload: Partial<Product>, existingId?: string) => Promise<void>;
}

const CATEGORIES = [
  'Serums & Elixirs',
  'Tonics & Mists',
  'Cleansers',
  'Lip & Cheek',
  'Hair Care',
  'Sun Care',
  'Body Rituals',
];

export const ProductEditorModal: React.FC<ProductEditorModalProps> = ({
  isOpen,
  product,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [status, setStatus] = useState<ProductStatus>('active');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('1299');
  const [compareAtPrice, setCompareAtPrice] = useState('');
  const [costPerItem, setCostPerItem] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [stock, setStock] = useState('25');
  const [images, setImages] = useState<ProductImage[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setImageUrlInput('');
    if (product) {
      setTitle(product.title);
      setSku(product.sku);
      setCategory(product.category);
      setStatus(product.status);
      setDescription(product.description);
      setPrice(String(product.price));
      setCompareAtPrice(
        product.compareAtPrice !== null ? String(product.compareAtPrice) : ''
      );
      setCostPerItem(
        product.costPerItem !== null ? String(product.costPerItem) : ''
      );
      setGstRate(String(product.gstRate));
      setStock(String(product.stock));
      setImages(product.images);
    } else {
      setTitle('');
      setSku(`KCB-${Math.floor(100 + Math.random() * 900)}`);
      setCategory(CATEGORIES[0]);
      setStatus('active');
      setDescription('');
      setPrice('1299');
      setCompareAtPrice('1599');
      setCostPerItem('420');
      setGstRate('18');
      setStock('30');
      setImages([]);
    }
  }, [isOpen, product]);

  if (!isOpen) return null;

  const numericPrice = Number(price) || 0;
  const numericCompareAt =
    compareAtPrice.trim() === '' ? null : Number(compareAtPrice);
  const numericCost = costPerItem.trim() === '' ? null : Number(costPerItem);
  const numericGst = Number(gstRate) || 18;
  const { profit, marginPct } = calculateMargin(numericPrice, numericCost);
  const discountPct = calculateDiscountPercent(numericPrice, numericCompareAt);
  const taxBreakdown = calculateTaxBreakdown(numericPrice, numericGst);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    setError(null);
    try {
      const uploadedImages: ProductImage[] = [];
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
          throw new Error(json.error || 'Image upload failed.');
        }

        uploadedImages.push({
          id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          url: json.url,
          alt: title.trim() || file.name,
          isPrimary: images.length === 0 && uploadedImages.length === 0,
          position: images.length + uploadedImages.length,
        });
      }
      setImages((prev) => [...prev, ...uploadedImages]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload image.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    if (!/^(\/|https?:\/\/)/i.test(trimmed)) {
      setError('Enter a valid image URL starting with https:// or /.');
      return;
    }
    setError(null);
    setImages((prev) => [
      ...prev,
      {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        url: trimmed,
        alt: title.trim() || 'Product image',
        isPrimary: prev.length === 0,
        position: prev.length,
      },
    ]);
    setImageUrlInput('');
  };

  const setPrimaryImage = (id: string) => {
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        isPrimary: img.id === id,
      }))
    );
  };

  const moveImage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const copy = [...images];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    setImages(copy.map((img, idx) => ({ ...img, position: idx })));
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const next = prev.filter((img) => img.id !== id);
      if (next.length > 0 && !next.some((img) => img.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next.map((img, idx) => ({ ...img, position: idx }));
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Partial<Product> = {
      title: title.trim(),
      handle: slugifyHandle(title),
      sku: sku.trim().toUpperCase(),
      category,
      status,
      description: description.trim(),
      price: Number(price),
      compareAtPrice:
        compareAtPrice.trim() === '' ? null : Number(compareAtPrice),
      costPerItem: costPerItem.trim() === '' ? null : Number(costPerItem),
      gstRate: Number(gstRate),
      stock: Number(stock),
      images,
    };

    const errors = validateProductInput(payload);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(payload, product?.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-editor-title"
    >
      <div className="bg-[#FAF9F7] border border-stone-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-6 py-4 bg-white border-b border-stone-200 flex items-center justify-between gap-4">
          <div>
            <h2
              id="product-editor-title"
              className="text-lg font-semibold text-zinc-900"
            >
              {product ? `Edit ${product.title}` : 'Add New Beauty Product'}
            </h2>
            <p className="text-xs text-stone-500">
              Updates sync immediately to KCross India Beauty Store
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product editor"
            className="p-2 text-stone-500 hover:text-zinc-900 hover:bg-stone-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 columns: Details + Media Manager */}
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <div>
                  <label
                    htmlFor="prod-title"
                    className="block text-xs font-medium text-zinc-800 mb-1.5"
                  >
                    Product Title
                  </label>
                  <input
                    id="prod-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Kashmiri Saffron Kumkumadi Radiance Elixir"
                    className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prod-desc"
                    className="block text-xs font-medium text-zinc-800 mb-1.5"
                  >
                    Description & Key Botanicals
                  </label>
                  <textarea
                    id="prod-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe ingredients, ritual usage, and skin benefits..."
                    className="w-full p-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="prod-category"
                      className="block text-xs font-medium text-zinc-800 mb-1.5"
                    >
                      Category
                    </label>
                    <select
                      id="prod-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="prod-sku"
                      className="block text-xs font-medium text-zinc-800 mb-1.5"
                    >
                      SKU Code
                    </label>
                    <input
                      id="prod-sku"
                      type="text"
                      required
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono uppercase bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="prod-stock"
                      className="block text-xs font-medium text-zinc-800 mb-1.5"
                    >
                      Stock Quantity
                    </label>
                    <input
                      id="prod-stock"
                      type="number"
                      min={0}
                      required
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    />
                  </div>
                </div>
              </div>

              {/* Media Control Panel */}
              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900">
                      Product Media Gallery
                    </h3>
                    <p className="text-xs text-stone-500">
                      Upload photos directly to backend storage or add an image URL
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploading ? 'Uploading...' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <label htmlFor="image-url-input" className="sr-only">
                      Add image by URL
                    </label>
                    <input
                      id="image-url-input"
                      type="text"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      placeholder="Paste image URL (https://... or /uploads/...)"
                      className="w-full h-9 pl-9 pr-3 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-800 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Add URL</span>
                  </button>
                </div>

                {images.length === 0 ? (
                  <div className="border border-dashed border-stone-300 rounded-lg py-8 px-4 text-center text-xs text-stone-500">
                    No product images yet. Upload a product photo or paste an image URL above.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {images.map((img, idx) => (
                      <div
                        key={img.id}
                        className={`border rounded-lg overflow-hidden bg-stone-50 ${
                          img.isPrimary ? 'border-rose-900 ring-1 ring-rose-900' : 'border-stone-200'
                        }`}
                      >
                        <div className="aspect-[4/3] relative bg-stone-100">
                          <ResilientImage src={img.url} alt={img.alt} />
                          {img.isPrimary && (
                            <span className="absolute top-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-zinc-900/85 text-white rounded">
                              Primary
                            </span>
                          )}
                        </div>
                        <div className="p-2 flex items-center justify-between gap-1 bg-white border-t border-stone-200">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveImage(idx, -1)}
                              disabled={idx === 0}
                              aria-label="Move image left"
                              className="p-1 text-stone-500 hover:text-zinc-900 disabled:opacity-30"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveImage(idx, 1)}
                              disabled={idx === images.length - 1}
                              aria-label="Move image right"
                              className="p-1 text-stone-500 hover:text-zinc-900 disabled:opacity-30"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            {!img.isPrimary && (
                              <button
                                type="button"
                                onClick={() => setPrimaryImage(img.id)}
                                aria-label="Set as primary image"
                                className="p-1 text-stone-500 hover:text-rose-900"
                                title="Set as primary"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeImage(img.id)}
                              aria-label="Remove image"
                              className="p-1 text-stone-400 hover:text-red-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right column: Status & Price Control */}
            <div className="space-y-6">
              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-semibold text-zinc-900">
                  Storefront Visibility
                </h3>
                <div>
                  <label
                    htmlFor="prod-status"
                    className="block text-xs font-medium text-zinc-800 mb-1.5"
                  >
                    Publishing Status
                  </label>
                  <select
                    id="prod-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProductStatus)}
                    className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                  >
                    <option value="active">Active (Live on Store)</option>
                    <option value="draft">Draft (Hidden)</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-semibold text-zinc-900">
                  Price & Margin Control
                </h3>

                <div>
                  <label
                    htmlFor="prod-price"
                    className="block text-xs font-medium text-zinc-800 mb-1.5"
                  >
                    Selling Price (₹ INR)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    min={1}
                    step="1"
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prod-compare-at"
                    className="block text-xs font-medium text-zinc-800 mb-1.5"
                  >
                    Compare-at MRP (₹ INR)
                  </label>
                  <input
                    id="prod-compare-at"
                    type="number"
                    min={0}
                    step="1"
                    placeholder="Optional strikethrough MRP"
                    value={compareAtPrice}
                    onChange={(e) => setCompareAtPrice(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                  />
                  {discountPct !== null && (
                    <p className="mt-1 text-xs font-medium text-rose-800 tabular-nums">
                      Storefront displays {discountPct}% off MRP
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="prod-cost"
                      className="block text-xs font-medium text-zinc-800 mb-1.5"
                    >
                      Cost per Item (₹)
                    </label>
                    <input
                      id="prod-cost"
                      type="number"
                      min={0}
                      step="1"
                      placeholder="0"
                      value={costPerItem}
                      onChange={(e) => setCostPerItem(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="prod-gst"
                      className="block text-xs font-medium text-zinc-800 mb-1.5"
                    >
                      GST Slab (%)
                    </label>
                    <select
                      id="prod-gst"
                      value={gstRate}
                      onChange={(e) => setGstRate(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                    >
                      <option value="5">5% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST</option>
                    </select>
                  </div>
                </div>

                <div className="pt-3 border-t border-stone-100 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Unit Profit</span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {profit !== null ? formatINR(profit) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Gross Margin</span>
                    <span className="font-mono font-medium text-emerald-700 tabular-nums">
                      {marginPct !== null ? `${marginPct}%` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Taxable Base</span>
                    <span className="font-mono text-zinc-700 tabular-nums">
                      {formatINR(taxBreakdown.basePrice)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">Included GST ({numericGst}%)</span>
                    <span className="font-mono text-zinc-700 tabular-nums">
                      {formatINR(taxBreakdown.taxAmount)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Saving...' : product ? 'Save Product & Sync' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
