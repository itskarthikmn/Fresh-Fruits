import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { SEED_CATEGORIES, SEED_PRODUCTS } from '../data/seedProducts';
import { auth, db, getAuthHeaders, handleFirestoreError, OperationType } from '../lib/firebase';
import { CategoryItem, FruitCategoryName, Product } from '../types';

export type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'name-asc' | 'stock-desc';

export const productService = {
  async fetchCatalogue(): Promise<{ products: Product[]; categories: CategoryItem[] }> {
    try {
      const [prodSnap, catSnap] = await Promise.all([
        getDocs(collection(db, 'products')),
        getDocs(collection(db, 'categories')),
      ]);
      if (!prodSnap.empty) {
        const products = prodSnap.docs.map((d) => d.data() as Product);
        const categories = !catSnap.empty
          ? catSnap.docs.map((d) => d.data() as CategoryItem)
          : SEED_CATEGORIES;
        return { products, categories };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.LIST, 'products');
      }
    }

    const response = await fetch('/api/products');
    if (!response.ok) {
      return { products: SEED_PRODUCTS, categories: SEED_CATEGORIES };
    }
    const data = await response.json();
    return {
      products: data.products || SEED_PRODUCTS,
      categories: data.categories || SEED_CATEGORIES,
    };
  },

  async fetchProductById(id: string): Promise<Product | null> {
    const response = await fetch(`/api/products/${encodeURIComponent(id)}`);
    if (!response.ok) return null;
    const data = await response.json();
    return data.product || null;
  },

  filterAndSortProducts(
    products: Product[],
    options: {
      category?: FruitCategoryName | string;
      searchQuery?: string;
      sortBy?: SortOption;
      onlyInStock?: boolean;
      includeDisabled?: boolean;
    }
  ): Product[] {
    const {
      category = 'All Fruits',
      searchQuery = '',
      sortBy = 'featured',
      onlyInStock = false,
      includeDisabled = false,
    } = options;

    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filtered = products.filter((p) => {
      if (!includeDisabled && !p.enabled) return false;
      if (onlyInStock && p.stock <= 0) return false;

      if (category && category !== 'All Fruits' && category !== 'all-fruits') {
        if (category === 'Seasonal Fruits' || category === 'seasonal-fruits') {
          if (!p.seasonal && p.category !== 'Seasonal Fruits') return false;
        } else {
          const catSlug = p.category.toLowerCase().replace(/\s+/g, '-');
          const targetSlug = category.toLowerCase().replace(/\s+/g, '-');
          if (p.category.toLowerCase() !== category.toLowerCase() && catSlug !== targetSlug) {
            return false;
          }
        }
      }

      if (normalizedQuery) {
        const matchName = p.name.toLowerCase().includes(normalizedQuery);
        const matchCat = p.category.toLowerCase().includes(normalizedQuery);
        const matchDesc = p.description.toLowerCase().includes(normalizedQuery);
        const matchOrigin = p.origin.toLowerCase().includes(normalizedQuery);
        if (!matchName && !matchCat && !matchDesc && !matchOrigin) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'price-asc') return a.price - b.price;
      if (sortBy === 'price-desc') return b.price - a.price;
      if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
      if (sortBy === 'stock-desc') return b.stock - a.stock;
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (a.bestSeller !== b.bestSeller) return a.bestSeller ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  },

  async createProduct(payload: Partial<Product>): Promise<Product> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/products', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to create product');
    }
    try {
      await setDoc(doc(db, 'products', data.product.id), data.product);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.CREATE, `products/${data.product.id}`);
      }
    }
    return data.product;
  },

  async updateProduct(id: string, payload: Partial<Product>): Promise<Product> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update product');
    }
    try {
      await setDoc(doc(db, 'products', data.product.id), data.product);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.UPDATE, `products/${data.product.id}`);
      }
    }
    return data.product;
  },

  async deleteProduct(id: string): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete product');
    }
  },

  async seedFirestoreCatalogueIfAdmin(_isAdmin?: boolean): Promise<void> {
    if (!auth.currentUser) return;
    try {
      const snap = await getDocs(collection(db, 'products'));
      if (snap.empty) {
        for (const cat of SEED_CATEGORIES) {
          await setDoc(doc(db, 'categories', cat.id), cat);
        }
        for (const prod of SEED_PRODUCTS) {
          await setDoc(doc(db, 'products', prod.id), prod);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.CREATE, 'products');
      }
    }
  },
};

export const inventoryService = {
  isInStock(product: Product, requestedQty = 1): boolean {
    return product.enabled && product.stock >= requestedQty && product.stock > 0;
  },

  getStockStatusLabel(product: Product): {
    label: string;
    tone: 'in-stock' | 'low-stock' | 'out-of-stock';
  } {
    if (!product.enabled || product.stock <= 0) {
      return { label: 'Out of Stock', tone: 'out-of-stock' };
    }
    if (product.stock <= 10) {
      return { label: `Only ${product.stock} ${product.unit} left`, tone: 'low-stock' };
    }
    return { label: `In Stock (${product.stock} ${product.unit})`, tone: 'in-stock' };
  },
};
