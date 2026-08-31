/**
 * Sync & Local Database Manager (IndexedDB via Dexie.js)
 * Manages local offline property persistence and bi-directional online sync with PostgreSQL
 */

class SyncDBManager {
  constructor() {
    this.isOnline = navigator.onLine;
    this.lastSyncTimestamp = localStorage.getItem('geo_last_sync_time') || null;
    this.syncInProgress = false;
    this.listeners = [];

    // Initialize Dexie local database
    this.db = new Dexie('GeoRealEstateDB');
    this.db.version(1).stores({
      properties: 'id, title, status, type, visibility, created_by, updated_at',
      syncQueue: 'id, action, timestamp' // action: 'CREATE', 'UPDATE', 'DELETE'
    });

    this.initNetworkListeners();
  }

  initNetworkListeners() {
    window.addEventListener('online', () => {
      console.log('[SyncDB] Connection restored. Triggering auto-sync...');
      this.isOnline = true;
      this.notifyStatus();
      this.syncWithServer();
    });

    window.addEventListener('offline', () => {
      console.log('[SyncDB] Connection lost. App in offline local DB mode.');
      this.isOnline = false;
      this.notifyStatus();
    });
  }

  onStatusChange(callback) {
    this.listeners.push(callback);
  }

  notifyStatus() {
    this.listeners.forEach(cb => cb({ isOnline: this.isOnline, syncing: this.syncInProgress }));
  }

  // Get all local properties from IndexedDB
  async getLocalProperties() {
    try {
      return await this.db.properties.toArray();
    } catch (err) {
      console.error('[SyncDB] Dexie read error:', err);
      return [];
    }
  }

  // Save/Add a property locally first
  async savePropertyLocal(propertyData) {
    const propId = propertyData.id || `prop_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const propItem = {
      ...propertyData,
      id: propId,
      updated_at: new Date().toISOString(),
      sync_status: this.isOnline ? 'synced' : 'pending'
    };

    // Write to local IndexedDB
    await this.db.properties.put(propItem);

    // Queue for sync if offline
    await this.db.syncQueue.put({
      id: propId,
      action: 'SAVE',
      data: propItem,
      timestamp: Date.now()
    });

    // If online, trigger sync immediately
    if (this.isOnline) {
      this.syncWithServer();
    }

    return propItem;
  }

  // Delete property locally
  async deletePropertyLocal(propId) {
    await this.db.properties.delete(propId);
    await this.db.syncQueue.put({
      id: propId,
      action: 'DELETE',
      timestamp: Date.now()
    });

    if (this.isOnline) {
      this.syncWithServer();
    }
  }

  // Two-way synchronization engine
  async syncWithServer() {
    if (!navigator.onLine || this.syncInProgress) return;
    this.syncInProgress = true;
    this.notifyStatus();

    try {
      // Step 1: Push offline changes from queue to Server
      const queueItems = await this.db.syncQueue.toArray();
      if (queueItems.length > 0) {
        console.log(`[SyncDB] Pushing ${queueItems.length} offline changes to backend...`);
        const saveItems = queueItems.filter(q => q.action === 'SAVE').map(q => q.data);
        
        if (saveItems.length > 0) {
          const pushRes = await fetch('/api/sync/push', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': localStorage.getItem('geo_auth_token') ? `Bearer ${localStorage.getItem('geo_auth_token')}` : ''
            },
            body: JSON.stringify({ changes: saveItems })
          });

          if (pushRes.ok) {
            const data = await pushRes.json();
            console.log('[SyncDB] Push success:', data);
            // Mark items as synced locally
            for (const syncedProp of data.synced) {
              await this.db.properties.put({ ...syncedProp, sync_status: 'synced' });
            }
          }
        }

        // Handle Deletions
        const deleteItems = queueItems.filter(q => q.action === 'DELETE');
        for (const del of deleteItems) {
          await fetch(`/api/properties/${del.id}`, {
            method: 'DELETE',
            headers: {
              'Authorization': localStorage.getItem('geo_auth_token') ? `Bearer ${localStorage.getItem('geo_auth_token')}` : ''
            }
          }).catch(e => console.warn('Delete sync error:', e));
        }

        // Clear local queue after successful sync
        await this.db.syncQueue.clear();
      }

      // Step 2: Pull latest server changes since last sync timestamp
      const since = this.lastSyncTimestamp || new Date(0).toISOString();
      const pullRes = await fetch(`/api/sync/pull?since=${encodeURIComponent(since)}`, {
        headers: {
          'Authorization': localStorage.getItem('geo_auth_token') ? `Bearer ${localStorage.getItem('geo_auth_token')}` : ''
        }
      });

      if (pullRes.ok) {
        const pullData = await pullRes.json();
        if (pullData.properties && pullData.properties.length > 0) {
          console.log(`[SyncDB] Pulled ${pullData.properties.length} updated properties from server.`);
          for (const serverProp of pullData.properties) {
            await this.db.properties.put({ ...serverProp, sync_status: 'synced' });
          }
        }
        this.lastSyncTimestamp = pullData.serverTime || new Date().toISOString();
        localStorage.setItem('geo_last_sync_time', this.lastSyncTimestamp);
      }
    } catch (err) {
      console.warn('[SyncDB] Sync cycle warning (likely offline/network blip):', err.message);
    } finally {
      this.syncInProgress = false;
      this.notifyStatus();
    }
  }
}

// Global instance
window.syncDB = new SyncDBManager();
