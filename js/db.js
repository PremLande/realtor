/**
 * Unified Client DB Interface with REST API fallback & sync to server SQLite container DB
 */
const DB_NAME = 'GeoRealEstateDB';
const DB_VERSION = 1;
const STORE_NAME = 'properties';

class PropertyDB {
  constructor() {
    this.db = null;
    this.useServerApi = true;
  }

  async init() {
    // Try connecting to local server API first
    try {
      const res = await fetch('/api/properties', { method: 'GET' });
      if (res.ok) {
        this.useServerApi = true;
        console.log('Connected to Container Server SQLite Database');
        return;
      }
    } catch (e) {
      console.log('Server API offline, switching to browser IndexedDB fallback');
      this.useServerApi = false;
    }

    // Fallback to IndexedDB if offline or static file server
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('title', 'title', { unique: false });
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = (event) => {
        console.error('IndexedDB Error:', event.target.error);
        reject(event.target.error);
      };
    });
  }

  async getAllProperties() {
    // Read directly from local Dexie database for instant offline/online response
    if (window.syncDB) {
      // Trigger background sync if online
      window.syncDB.syncWithServer();
      const localProps = await window.syncDB.getLocalProperties();
      if (localProps && localProps.length > 0) {
        return localProps;
      }
    }

    if (this.useServerApi) {
      try {
        const res = await fetch('/api/properties');
        if (res.ok) {
          const text = await res.text();
          const props = text ? JSON.parse(text) : [];
          // Populate local Dexie DB with fetched props
          if (window.syncDB && props.length > 0) {
            for (const p of props) {
              await window.syncDB.db.properties.put({ ...p, sync_status: 'synced' });
            }
          }
          return props;
        }
      } catch (e) {
        console.warn('API error, reading from local DB fallback:', e);
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.db) { resolve([]); return; }
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  async getPropertyById(id) {
    if (window.syncDB) {
      const localItem = await window.syncDB.db.properties.get(id);
      if (localItem) return localItem;
    }

    if (this.useServerApi) {
      try {
        const res = await fetch(`/api/properties/${id}`);
        if (res.ok) return await res.json();
      } catch (e) {
        console.warn('API error, falling back:', e);
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.db) { resolve(null); return; }
      const transaction = this.db.transaction([STORE_NAME], 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async saveProperty(property) {
    // Route save operation through window.syncDB
    if (window.syncDB) {
      return await window.syncDB.savePropertyLocal(property);
    }

    if (this.useServerApi) {
      try {
        const token = localStorage.getItem('auth_token');
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/properties', {
          method: 'POST',
          headers,
          body: JSON.stringify(property)
        });
        if (res.ok) return await res.json();
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to save property');
      } catch (e) {
        console.warn('API save error, falling back:', e.message);
        if (e.message.includes('Authentication token') || e.message.includes('expired')) {
          throw e;
        }
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.db) { reject(new Error('No DB initialized')); return; }
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);

      if (!property.id) {
        property.id = 'prop_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        property.createdAt = new Date().toISOString();
      } else {
        property.updatedAt = new Date().toISOString();
      }

      const request = store.put(property);

      request.onsuccess = () => resolve(property);
      request.onerror = () => reject(request.error);
    });
  }

  async deleteProperty(id) {
    if (window.syncDB) {
      await window.syncDB.deletePropertyLocal(id);
      return true;
    }

    if (this.useServerApi) {
      try {
        const token = localStorage.getItem('auth_token');
        const headers = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`/api/properties/${id}`, { 
          method: 'DELETE',
          headers 
        });
        if (res.ok) return true;
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to delete property');
      } catch (e) {
        console.warn('API delete error:', e.message);
        throw e;
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.db) { resolve(false); return; }
      const transaction = this.db.transaction([STORE_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.delete(id);

      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    });
  }

  // Seed sample initial properties if database is empty
  async seedInitialDataIfEmpty() {
    const existing = await this.getAllProperties();
    if (existing.length === 0) {
      const initialSeed = [
        {
          id: 'prop_seed_1',
          title: 'Ocean View Modern Villa',
          price: 1250000,
          status: 'sale',
          type: 'Villa',
          bedrooms: 4,
          bathrooms: 4,
          areaSqFt: 3800,
          address: 'Coastal Heights Highway, San Francisco, CA',
          lat: 37.7749,
          lng: -122.4194,
          image: './assets/villa.jpg',
          description: 'Architectural masterpiece featuring panoramic ocean views, infinity pool, modern glass layout, and smart home system.',
          createdAt: new Date(Date.now() - 86400000 * 3).toISOString()
        },
        {
          id: 'prop_seed_2',
          title: 'Skyline Luxury Penthouse',
          price: 4500,
          status: 'rent',
          type: 'Apartment',
          bedrooms: 2,
          bathrooms: 2,
          areaSqFt: 1850,
          address: '742 Market Street, Downtown, San Francisco, CA',
          lat: 37.788,
          lng: -122.401,
          image: './assets/penthouse.jpg',
          description: 'High-floor penthouse apartment with private terrace, sunset skyline view, floor-to-ceiling glass, and concierge service.',
          createdAt: new Date(Date.now() - 86400000 * 1).toISOString()
        }
      ];

      for (const item of initialSeed) {
        await this.saveProperty(item);
      }
      console.log('Database pre-seeded with initial properties');
    }
  }
}

window.propertyDB = new PropertyDB();
