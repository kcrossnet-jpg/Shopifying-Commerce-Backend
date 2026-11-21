import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import type { OrderRecord, ProductImage } from '../types/store';
import { formatINR } from '../utils/pricing';
import { ProductImage as ResilientImage } from './ProductImage';

interface StorefrontProduct {
  id: string;
  title: string;
  handle: string;
  sku: string;
  category: string;
  description: string;
  currency: 'INR';
  price: number;
  compareAtPrice: number | null;
  discountPercent: number | null;
  gstRate: number;
  inStock: boolean;
  stock: number;
  primaryImage: string | null;
  images: ProductImage[];
}

interface StorefrontViewProps {
  refreshTrigger: number;
  onOrderCreated: () => Promise<void>;
}

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  refreshTrigger,
  onOrderCreated,
}) => {
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [storeName, setStoreName] = useState('KCross India Beauty Store');
  const [loading, setLoading] = useState(true);
  const [pausedError, setPausedError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeProduct, setActiveProduct] = useState<StorefrontProduct | null>(null);
  const [activeGalleryUrl, setActiveGalleryUrl] = useState<string | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [cart, setCart] = useState<Array<{ product: StorefrontProduct; quantity: number }>>([]);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'UPI' | 'RAZORPAY'>('COD');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);

  const loadStorefront = async () => {
    setLoading(true);
    setPausedError(null);
    try {
      const res = await fetch('/api/storefront/products');
      const data = await res.json();
      if (!res.ok) {
        setPausedError(data.error || 'Storefront unavailable.');
        setProducts([]);
      } else {
        setStoreName(data.store?.name || 'KCross India Beauty Store');
        setProducts(data.products || []);
      }
    } catch {
      setPausedError('Unable to reach KCross India Beauty Store API.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStorefront();
  }, [refreshTrigger]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category)));
    return ['All', ...cats.slice(0, 4)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'All') return products;
    return products.filter((p) => p.category === selectedCategory);
  }, [products, selectedCategory]);

  const bagCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const bagSubtotal = cart.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0
  );

  const addToBag = (product: StorefrontProduct) => {
    setConfirmedOrder(null);
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, quantity: Math.min(product.stock, i.quantity + 1) }
            : i
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    setBagOpen(true);
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? {
                ...item,
                quantity: Math.min(item.product.stock, item.quantity + delta),
              }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);
    setSubmittingOrder(true);
    try {
      const res = await fetch('/api/storefront/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          phone,
          address,
          postalCode,
          paymentMethod,
          items: cart.map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not place order.');
      }
      setConfirmedOrder(data.order);
      setCart([]);
      setCustomerName('');
      setPhone('');
      setAddress('');
      setPostalCode('');
      await onOrderCreated();
      await loadStorefront();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div className="bg-[#FAF9F7] border border-stone-200 rounded-xl overflow-hidden">
      {/* Strict 3-zone Storefront Top Bar */}
      <header className="bg-white border-b border-stone-200 px-6 py-4 flex items-center justify-between gap-8">
        <a
          href="#storefront-top"
          onClick={(e) => {
            e.preventDefault();
            setSelectedCategory('All');
          }}
          className="font-['Cormorant_Garamond',serif] text-2xl font-semibold tracking-tight text-zinc-900 whitespace-nowrap shrink-0"
        >
          KCross India
        </a>

        <nav
          aria-label="Storefront categories"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600"
        >
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                selectedCategory === cat
                  ? 'text-zinc-900 border-b border-zinc-900'
                  : 'hover:text-zinc-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setBagOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span className="tabular-nums">Bag ({bagCount})</span>
        </button>
      </header>

      {/* Hero Showcase */}
      <section
        id="storefront-top"
        className="grid grid-cols-1 lg:grid-cols-12 items-stretch bg-white border-b border-stone-200"
      >
        <div className="lg:col-span-5 p-8 lg:p-12 flex flex-col justify-center">
          <p className="text-xs font-medium uppercase tracking-widest text-rose-900">
            {storeName}
          </p>
          <h2 className="mt-3 font-['Cormorant_Garamond',serif] text-4xl lg:text-5xl font-semibold text-zinc-900 leading-[1.08] [text-wrap:balance]">
            Botanical Rituals, Crafted in India
          </h2>
          <p className="mt-4 text-sm text-stone-600 leading-relaxed max-w-md">
            Small-batch saffron elixirs, Kannauj rosewater hydrosols, and cold-pressed Ayurvedic formulations—synced live with your store catalog.
          </p>
          <div className="mt-6">
            <a
              href="#storefront-collection"
              className="inline-flex items-center px-5 py-2.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap"
            >
              Shop Collection
            </a>
          </div>
        </div>
        <div className="lg:col-span-7 min-h-[280px] lg:min-h-[380px] bg-stone-100">
          <ResilientImage
            src="/src/assets/images/hero_kcross_beauty_1794656496755.jpg"
            alt="KCross India Beauty Store luxury botanical skincare flatlay"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* Featured Product Grid */}
      <section id="storefront-collection" className="p-6 lg:p-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="font-['Cormorant_Garamond',serif] text-2xl font-semibold text-zinc-900">
              {selectedCategory === 'All' ? 'Apothecary Collection' : selectedCategory}
            </h3>
            <p className="text-xs text-stone-500 tabular-nums">
              {filteredProducts.length} formulations · Prices inclusive of GST
            </p>
          </div>
          <div className="flex md:hidden items-center gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === cat
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white border border-stone-200 text-stone-600'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {pausedError ? (
          <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-600">
            {pausedError}
          </div>
        ) : loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-80 bg-stone-200/50 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-600">
            No active products in this category yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {filteredProducts.map((product) => (
              <article
                key={product.id}
                className="bg-white border border-stone-200 rounded-lg overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveProduct(product);
                    setActiveGalleryUrl(product.primaryImage);
                  }}
                  className="aspect-[4/3] w-full bg-stone-100 overflow-hidden text-left"
                >
                  <ResilientImage
                    src={product.primaryImage}
                    alt={product.title}
                    fallbackLabel={product.title}
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider text-stone-500">
                      <span>{product.category}</span>
                      <span>{product.inStock ? 'In Stock' : 'Sold Out'}</span>
                    </div>
                    <h4 className="mt-1.5 text-base font-semibold text-zinc-900 line-clamp-2">
                      {product.title}
                    </h4>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-100">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[15px] font-semibold font-mono tabular-nums text-zinc-900">
                        {formatINR(product.price)}
                      </span>
                      {product.compareAtPrice && product.compareAtPrice > product.price && (
                        <span className="text-xs font-mono tabular-nums text-stone-400 line-through">
                          {formatINR(product.compareAtPrice)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!product.inStock}
                      onClick={() => addToBag(product)}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-rose-900 rounded-lg transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {product.inStock ? 'Add to Bag' : 'Sold Out'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Product Detail Modal */}
      {activeProduct && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdp-title"
        >
          <div className="bg-white border border-stone-200 rounded-xl max-w-3xl w-full overflow-hidden shadow-xl grid grid-cols-1 md:grid-cols-2">
            <div className="bg-stone-100 p-4 flex flex-col gap-3">
              <div className="aspect-[4/3] rounded-lg overflow-hidden bg-stone-200">
                <ResilientImage
                  src={activeGalleryUrl || activeProduct.primaryImage}
                  alt={activeProduct.title}
                />
              </div>
              {activeProduct.images.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto">
                  {activeProduct.images.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setActiveGalleryUrl(img.url)}
                      aria-label={`View image ${img.alt}`}
                      className={`w-16 h-12 rounded-md overflow-hidden border shrink-0 ${
                        (activeGalleryUrl || activeProduct.primaryImage) === img.url
                          ? 'border-rose-900 ring-1 ring-rose-900'
                          : 'border-stone-200'
                      }`}
                    >
                      <ResilientImage src={img.url} alt={img.alt} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="p-6 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xs uppercase tracking-wider text-stone-500">
                    {activeProduct.category} · {activeProduct.sku}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveProduct(null)}
                    aria-label="Close product detail"
                    className="p-1 text-stone-400 hover:text-zinc-900"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <h3
                  id="pdp-title"
                  className="mt-2 font-['Cormorant_Garamond',serif] text-2xl font-semibold text-zinc-900"
                >
                  {activeProduct.title}
                </h3>
                <div className="mt-3 flex items-baseline gap-2.5">
                  <span className="text-xl font-semibold font-mono tabular-nums text-zinc-900">
                    {formatINR(activeProduct.price)}
                  </span>
                  {activeProduct.compareAtPrice &&
                    activeProduct.compareAtPrice > activeProduct.price && (
                      <>
                        <span className="text-sm font-mono tabular-nums text-stone-400 line-through">
                          {formatINR(activeProduct.compareAtPrice)}
                        </span>
                        {activeProduct.discountPercent && (
                          <span className="text-xs font-medium text-rose-800 tabular-nums">
                            Save {activeProduct.discountPercent}%
                          </span>
                        )}
                      </>
                    )}
                </div>
                <p className="mt-4 text-sm text-stone-600 leading-relaxed">
                  {activeProduct.description}
                </p>
              </div>
              <div className="space-y-2 pt-4 border-t border-stone-100">
                <div className="text-xs text-stone-500 tabular-nums">
                  {activeProduct.stock} units available · Inclusive of {activeProduct.gstRate}% GST
                </div>
                <button
                  type="button"
                  disabled={!activeProduct.inStock}
                  onClick={() => {
                    addToBag(activeProduct);
                    setActiveProduct(null);
                  }}
                  className="w-full py-2.5 px-4 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-40"
                >
                  Add to Shopping Bag — {formatINR(activeProduct.price)}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Shopping Bag & COD/UPI Checkout Drawer */}
      {bagOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping Bag"
        >
          <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-stone-200 shadow-2xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900">
                Your Bag ({bagCount})
              </h3>
              <button
                type="button"
                onClick={() => setBagOpen(false)}
                aria-label="Close shopping bag"
                className="p-1.5 text-stone-500 hover:text-zinc-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {confirmedOrder ? (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>Order {confirmedOrder.orderNumber} Confirmed</span>
                  </div>
                  <p className="text-xs text-emerald-900">
                    Preparing shipment for {confirmedOrder.customerName} ({confirmedOrder.paymentMethod}). Total{' '}
                    <span className="font-mono font-semibold">
                      {formatINR(confirmedOrder.totalAmount)}
                    </span>
                    .
                  </p>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-12 text-center text-sm text-stone-500">
                  Your KCross India Beauty Store bag is empty.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-stone-100">
                    {cart.map(({ product, quantity }) => (
                      <div key={product.id} className="py-3 flex gap-3">
                        <div className="w-16 h-16 rounded-md overflow-hidden border border-stone-200 shrink-0 bg-stone-100">
                          <ResilientImage
                            src={product.primaryImage}
                            alt={product.title}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-zinc-900 line-clamp-1">
                            {product.title}
                          </div>
                          <div className="mt-0.5 text-xs font-mono tabular-nums text-stone-500">
                            {formatINR(product.price)}
                          </div>
                          <div className="mt-2 inline-flex items-center border border-stone-200 rounded-md">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${product.title}`}
                              onClick={() => updateQty(product.id, -1)}
                              className="p-1 text-stone-600 hover:text-zinc-900"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-mono tabular-nums">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${product.title}`}
                              onClick={() => updateQty(product.id, 1)}
                              className="p-1 text-stone-600 hover:text-zinc-900"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleCheckout} className="pt-4 border-t border-stone-200 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                      India Delivery & Checkout
                    </h4>
                    {checkoutError && (
                      <div
                        role="alert"
                        className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                      >
                        {checkoutError}
                      </div>
                    )}
                    <input
                      type="text"
                      required
                      placeholder="Full Name"
                      aria-label="Customer full name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                    />
                    <input
                      type="tel"
                      required
                      placeholder="Phone Number (+91)"
                      aria-label="Phone number"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Street Address, City"
                      aria-label="Delivery address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="PIN Code"
                        aria-label="Postal PIN code"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        className="w-full h-9 px-3 text-sm font-mono border border-stone-200 rounded-lg"
                      />
                      <select
                        aria-label="Payment method"
                        value={paymentMethod}
                        onChange={(e) =>
                          setPaymentMethod(e.target.value as 'COD' | 'UPI' | 'RAZORPAY')
                        }
                        className="w-full h-9 px-3 text-xs font-medium border border-stone-200 rounded-lg bg-white"
                      >
                        <option value="COD">Cash on Delivery (COD)</option>
                        <option value="UPI">UPI Instant Pay</option>
                        <option value="RAZORPAY">Razorpay Online</option>
                      </select>
                    </div>
                    <div className="pt-2 flex items-center justify-between text-sm font-semibold">
                      <span>Total Payable</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(bagSubtotal)}
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={submittingOrder}
                      className="w-full py-2.5 px-4 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {submittingOrder
                        ? 'Placing Order...'
                        : `Place Order (${paymentMethod})`}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
