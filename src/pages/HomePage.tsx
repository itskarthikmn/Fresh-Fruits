import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Leaf, ShieldCheck, Star, Truck } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { ResilientFruitImage } from '../components/ResilientFruitImage';
import { useStore } from '../context/StoreContext';
import { HERO_BANNER_IMAGE } from '../data/seedProducts';

export const HomePage: React.FC = () => {
  const { products, categories, showToast } = useStore();
  const [newsletterEmail, setNewsletterEmail] = useState('');

  const enabledProducts = products.filter((p) => p.enabled);
  const featuredFruits = enabledProducts.filter((p) => p.featured).slice(0, 4);
  const bestSellers = enabledProducts.filter((p) => p.bestSeller).slice(0, 4);
  const seasonalFruits = enabledProducts.filter((p) => p.seasonal).slice(0, 4);

  const handleNewsletterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    showToast('Subscribed to FreshBasket seasonal harvest updates!', 'success');
    setNewsletterEmail('');
  };

  return (
    <div className="space-y-20 pb-20">
      {/* HERO BANNER */}
      <section className="bg-[#F2EFE9] border-b border-stone-200/80">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1B4332]">
                <Leaf className="w-4 h-4 text-[#2D6A4F]" />
                <span>Direct Orchard Harvest · Daily Cold-Chain Dispatch</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold text-[#14281D] tracking-tight leading-[1.08]">
                Fresh Fruits, Delivered Fresh.
              </h1>

              <p className="text-base sm:text-lg text-stone-600 leading-relaxed max-w-[54ch]">
                Shop handpicked seasonal fruits and enjoy freshness at your doorstep. Sourced
                directly from Kashmir valleys, Ratnagiri orchards, and Mahabaleshwar farms.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  to="/shop"
                  className="px-7 py-3.5 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-sm inline-flex items-center gap-2.5 transition-colors shadow-xs"
                >
                  <span>Shop Now</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/category/seasonal-fruits"
                  className="px-6 py-3.5 rounded-xl bg-white hover:bg-stone-100 text-[#14281D] border border-stone-300 font-semibold text-sm transition-colors"
                >
                  Explore Seasonal Picks
                </Link>
              </div>

              <div className="pt-4 grid grid-cols-3 gap-6 border-t border-stone-200/90 max-w-lg">
                <div>
                  <p className="font-display font-bold text-xl text-[#14281D] tabular-nums">100%</p>
                  <p className="text-xs text-stone-600 mt-0.5">Naturally Ripened</p>
                </div>
                <div>
                  <p className="font-display font-bold text-xl text-[#14281D] tabular-nums">24h</p>
                  <p className="text-xs text-stone-600 mt-0.5">Farm to Doorstep</p>
                </div>
                <div>
                  <p className="font-display font-bold text-xl text-[#14281D] tabular-nums">12+</p>
                  <p className="text-xs text-stone-600 mt-0.5">Handpicked Varieties</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative rounded-3xl overflow-hidden border border-stone-200 shadow-lg bg-stone-100 aspect-[16/10]">
                <ResilientFruitImage
                  src={HERO_BANNER_IMAGE}
                  alt="FreshBasket assortment of Kashmir apples, Alphonso mangoes, Nagpur oranges and berries"
                  priority
                  className="w-full h-full"
                />
                <div className="absolute bottom-4 left-4 right-4 sm:right-auto bg-white/95 backdrop-blur-xs px-4 py-3 rounded-xl border border-stone-200/90 shadow-sm">
                  <p className="text-xs font-semibold text-[#1B4332]">
                    Morning Harvest Batch Verified
                  </p>
                  <p className="text-[11px] text-stone-600 mt-0.5">
                    Free doorstep delivery on orders ₹500 and above · Code:{' '}
                    <span className="font-mono font-semibold text-[#E76F51]">FRESH10</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PRODUCT CATEGORIES */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
              Curated Orchards
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
              Shop by Category
            </h2>
          </div>
          <Link
            to="/shop"
            className="text-sm font-semibold text-[#1B4332] hover:text-[#2D6A4F] inline-flex items-center gap-1.5"
          >
            <span>View Full Catalogue</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {categories.map((cat) => (
            <Link
              key={cat.id}
              to={cat.slug === 'all-fruits' ? '/shop' : `/category/${cat.slug}`}
              className="group p-4 rounded-2xl bg-white border border-stone-200/90 hover:border-[#1B4332] transition-all flex flex-col justify-between min-h-[108px]"
            >
              <span className="text-xs font-mono text-stone-400 group-hover:text-[#2D6A4F] transition-colors">
                0{categories.indexOf(cat) + 1}
              </span>
              <div>
                <p className="font-display font-semibold text-sm text-[#14281D] group-hover:text-[#1B4332]">
                  {cat.name}
                </p>
                <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-1">{cat.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* FEATURED FRUITS */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
              Handpicked Daily
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
              Featured Fruits
            </h2>
          </div>
          <Link
            to="/shop"
            className="text-sm font-semibold text-[#1B4332] hover:text-[#2D6A4F] inline-flex items-center gap-1.5"
          >
            <span>Browse All Featured</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {featuredFruits.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* BEST SELLERS */}
      <section className="bg-[#F2EFE9]/70 py-16 border-y border-stone-200/80">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#E76F51]">
                Customer Favorites
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
                Best Sellers
              </h2>
            </div>
            <Link
              to="/shop"
              className="text-sm font-semibold text-[#1B4332] hover:text-[#2D6A4F] inline-flex items-center gap-1.5"
            >
              <span>Shop All Fruits</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {bestSellers.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </div>
      </section>

      {/* SEASONAL FRUITS */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
              Limited Harvest Window
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
              Seasonal Fruits
            </h2>
          </div>
          <Link
            to="/category/seasonal-fruits"
            className="text-sm font-semibold text-[#1B4332] hover:text-[#2D6A4F] inline-flex items-center gap-1.5"
          >
            <span>View Seasonal Collection</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {seasonalFruits.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* WHY CHOOSE FRESHBASKET */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-3xl border border-stone-200/90 p-8 sm:p-12">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
              The FreshBasket Standard
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
              Why Choose FreshBasket
            </h2>
            <p className="text-sm text-stone-600 mt-2">
              Every basket goes through a three-stage quality inspection before leaving our
              temperature-controlled packing facility.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <Leaf className="w-5 h-5" />
              </div>
              <h3 className="font-display font-semibold text-base text-[#14281D]">
                100% Carbide-Free Ripening
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Zero artificial ripening agents or wax coatings. Every fruit ripens naturally for
                authentic orchard sweetness.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <Truck className="w-5 h-5" />
              </div>
              <h3 className="font-display font-semibold text-base text-[#14281D]">
                Express Cold-Chain Delivery
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Breathable, bruise-resistant fruit trays keep berries, grapes, and mangoes crisp
                until doorstep handover.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="font-display font-semibold text-base text-[#14281D]">
                Harvested Within 24 Hours
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Small-batch procurement guarantees no long cold-storage aging—just vibrant,
                nutrient-dense produce.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-display font-semibold text-base text-[#14281D]">
                Verified Razorpay Checkout
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Server-verified pricing and cryptographic HMAC-SHA256 payment confirmation with
                instant refund protection.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CUSTOMER TESTIMONIALS */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
            Verified Household Reviews
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-1">
            What Our Customers Say
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              name: 'Ananya Deshmukh',
              city: 'Bengaluru',
              quote:
                'The Ratnagiri Alphonso mangoes and Mahabaleshwar strawberries arrived spotless in ventilated trays. Easily the freshest fruit delivery we have used.',
              item: 'Ordered Alphonso Mangoes & Fresh Strawberries',
            },
            {
              name: 'Rohan Kulkarni',
              city: 'Pune',
              quote:
                'Kashmir apples are genuinely crisp and sweet without any wax coating. My kids love the seedless Nashik green grapes for their school lunchbox.',
              item: 'Ordered Kashmir Apples & Green Grapes',
            },
            {
              name: 'Meera Nair',
              city: 'Mumbai',
              quote:
                'Transparent pricing, accurate weight per pack, and super smooth Razorpay checkout. Order tracking kept me updated right up to doorstep delivery.',
              item: 'Ordered Nagpur Oranges & Pomegranate',
            },
          ].map((review) => (
            <div
              key={review.name}
              className="bg-white rounded-2xl border border-stone-200/90 p-6 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-1 text-[#E76F51]">
                  {[...Array(5)].map((_, idx) => (
                    <Star key={idx} className="w-4 h-4 fill-current" />
                  ))}
                </div>
                <p className="text-sm text-stone-700 leading-relaxed">“{review.quote}”</p>
              </div>
              <div className="pt-3 border-t border-stone-100">
                <p className="font-display font-semibold text-sm text-[#14281D]">
                  {review.name} · <span className="font-normal text-stone-500">{review.city}</span>
                </p>
                <p className="text-xs text-[#2D6A4F] mt-0.5 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{review.item}</span>
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* NEWSLETTER SECTION */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#1B4332] text-white rounded-3xl p-8 sm:p-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="max-w-xl space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#D8F3DC]">
              Orchard Harvest Alerts
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold">
              Get Notified When New Seasonal Batches Arrive
            </h2>
            <p className="text-sm text-stone-200">
              Receive weekly harvest schedules and ₹50 off your first seasonal fruit box.
            </p>
          </div>

          <form
            onSubmit={handleNewsletterSubmit}
            className="w-full lg:w-auto flex flex-col sm:flex-row gap-3"
          >
            <input
              type="email"
              required
              value={newsletterEmail}
              onChange={(e) => setNewsletterEmail(e.target.value)}
              placeholder="Enter your email address"
              className="w-full sm:w-72 px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder:text-stone-300 text-sm focus:outline-none focus:border-[#D8F3DC]"
            />
            <button
              type="submit"
              className="px-6 py-3 rounded-xl bg-[#E76F51] hover:bg-[#d65f41] text-white font-semibold text-sm transition-colors whitespace-nowrap"
            >
              Subscribe
            </button>
          </form>
        </div>
      </section>
    </div>
  );
};
