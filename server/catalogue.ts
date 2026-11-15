import type { Firestore } from 'firebase-admin/firestore';
import { productImagePath, SEED_CATEGORIES, SEED_PRODUCTS } from '../src/data/seedProducts.ts';

const SEED_IDS = new Set(SEED_PRODUCTS.map((p) => p.id));

/** Image references written by older builds that do not resolve in a production build. */
export function isLegacyImageUrl(url: unknown): boolean {
  const value = String(url || '');
  return !value || value.startsWith('/src/assets/') || value.startsWith('fruit://');
}

let catalogueReady: Promise<void> | null = null;

/**
 * Once per warm instance:
 *  - seeds categories/products only if the collections are empty (never re-creates products an
 *    admin deleted, never overwrites admin price/stock edits);
 *  - migrates the 12 seed products' legacy image references to their own /images/products/*.jpg.
 */
export function ensureCatalogue(db: Firestore): Promise<void> {
  if (!catalogueReady) {
    catalogueReady = runCatalogueMaintenance(db).catch((err) => {
      catalogueReady = null; // retry on the next request
      console.error('[catalogue] maintenance failed:', err?.message || err);
    });
  }
  return catalogueReady;
}

async function runCatalogueMaintenance(db: Firestore): Promise<void> {
  const [productSnap, categorySnap] = await Promise.all([
    db.collection('products').get(),
    db.collection('categories').get(),
  ]);
  const batch = db.batch();
  let writes = 0;

  if (categorySnap.empty) {
    for (const category of SEED_CATEGORIES) {
      batch.set(db.collection('categories').doc(category.id), category);
      writes += 1;
    }
  }

  if (productSnap.empty) {
    for (const product of SEED_PRODUCTS) {
      batch.set(db.collection('products').doc(product.id), product);
      writes += 1;
    }
  } else {
    for (const docSnap of productSnap.docs) {
      const data = docSnap.data();
      if (SEED_IDS.has(docSnap.id) && isLegacyImageUrl(data.imageUrl)) {
        batch.update(docSnap.ref, {
          imageUrl: productImagePath(docSnap.id),
          updatedAt: new Date().toISOString(),
        });
        writes += 1;
      }
    }
  }

  if (writes > 0) {
    await batch.commit();
    console.log(`[catalogue] applied ${writes} seed/migration write(s)`);
  }
}
