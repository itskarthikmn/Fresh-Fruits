import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Filter, Search, SlidersHorizontal, X } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { productService, SortOption } from '../services/productService';

export const ShopPage: React.FC = () => {
  const { category: routeCategorySlug } = useParams<{ category?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { products, categories, loadingCatalogue } = useStore();

  const initialQuery = searchParams.get('q') || '';
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [onlyInStock, setOnlyInStock] = useState(false);

  useEffect(() => {
    setSearchQuery(searchParams.get('q') || '');
  }, [searchParams]);

  const activeCategoryObj = useMemo(() => {
    if (!routeCategorySlug) {
      return categories.find((c) => c.slug === 'all-fruits') || {
        id: 'cat-all',
        name: 'All Fruits' as const,
        slug: 'all-fruits',
        description: 'Complete collection of handpicked farm-fresh fruits.',
      };
    }
    return (
      categories.find(
        (c) =>
          c.slug.toLowerCase() === routeCategorySlug.toLowerCase() ||
          c.name.toLowerCase() === routeCategorySlug.toLowerCase()
      ) || {
        id: 'cat-custom',
        name: 'All Fruits' as const,
        slug: routeCategorySlug,
        description: 'Filtered fruit selection.',
      }
    );
  }, [routeCategorySlug, categories]);

  const filteredProducts = useMemo(() => {
    return productService.filterAndSortProducts(products, {
      category: routeCategorySlug || 'All Fruits',
      searchQuery,
      sortBy,
      onlyInStock,
    });
  }, [products, routeCategorySlug, searchQuery, sortBy, onlyInStock]);

  const handleClearSearch = () => {
    setSearchQuery('');
    searchParams.delete('q');
    setSearchParams(searchParams);
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header */}
      <div className="border-b border-stone-200 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-stone-500 mb-2">
            <Link to="/" className="hover:text-[#1B4332]">
              Home
            </Link>
            <span>/</span>
            <span className="text-[#14281D] font-medium">{activeCategoryObj.name}</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#14281D]">
            {activeCategoryObj.name}
          </h1>
          <p className="text-sm text-stone-600 mt-1">{activeCategoryObj.description}</p>
        </div>

        <div className="text-xs text-stone-500 font-mono tabular-nums">
          Showing {filteredProducts.length} of {products.filter((p) => p.enabled).length} varieties
        </div>
      </div>

      {/* Category Navigation Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2">
        {categories.map((cat) => {
          const isSelected =
            (!routeCategorySlug && cat.slug === 'all-fruits') ||
            routeCategorySlug?.toLowerCase() === cat.slug.toLowerCase();
          return (
            <Link
              key={cat.id}
              to={cat.slug === 'all-fruits' ? '/shop' : `/category/${cat.slug}`}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors border ${
                isSelected
                  ? 'bg-[#1B4332] text-white border-[#1B4332]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300'
              }`}
            >
              {cat.name}
            </Link>
          );
        })}
      </div>

      {/* Search, Filter and Sort Controls */}
      <div className="bg-white p-4 rounded-2xl border border-stone-200/90 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by fruit name, origin (e.g. Kashmir, Ratnagiri), or flavor notes..."
            className="w-full pl-10 pr-9 py-2.5 text-sm bg-stone-50 border border-stone-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#1B4332]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyInStock}
              onChange={(e) => setOnlyInStock(e.target.checked)}
              className="rounded border-stone-300 text-[#1B4332] focus:ring-[#1B4332]"
            />
            <Filter className="w-3.5 h-3.5 text-stone-500" />
            <span>In Stock Only</span>
          </label>

          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-stone-500" />
            <span className="text-xs font-medium text-stone-600">Sort by:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="px-3 py-2 text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl text-[#14281D] focus:outline-none focus:border-[#1B4332]"
            >
              <option value="featured">Featured & Best Sellers</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="name-asc">Name: A to Z</option>
              <option value="stock-desc">Availability</option>
            </select>
          </div>
        </div>
      </div>

      {/* Product Grid */}
      {loadingCatalogue ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[...Array(8)].map((_, i) => (
            <div
              key={i}
              className="h-96 rounded-2xl bg-stone-200/60 animate-pulse border border-stone-200"
            />
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center max-w-lg mx-auto space-y-4">
          <p className="font-display text-xl font-bold text-[#14281D]">
            No matching fruits found
          </p>
          <p className="text-sm text-stone-600">
            We couldn’t find any fruits matching your current search or filter criteria. Try
            resetting your filters or browsing all categories.
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                handleClearSearch();
                setOnlyInStock(false);
                setSortBy('featured');
              }}
              className="px-5 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold hover:bg-[#143325] transition-colors"
            >
              Reset Filters
            </button>
            <Link
              to="/shop"
              className="px-5 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition-colors"
            >
              View All Fruits
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {filteredProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
};
