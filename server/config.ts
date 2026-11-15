// Fixed Firebase target. The backend must only ever talk to this project/database.
export const FIREBASE_PROJECT_ID = 'fresh-fruits-23';
export const FIRESTORE_DATABASE_ID = '(default)';

// Bootstrap administrator. Must stay in sync with isBootstrappedAdmin() in firestore.rules.
// Additional admins are granted by creating admins/{uid} documents (Firebase console or an admin).
export const BOOTSTRAP_ADMIN_EMAILS = ['thekarthikmn@gmail.com'];

export const CURRENCY = 'INR' as const;
