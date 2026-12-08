(function (root) {
  'use strict';

  function open() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        reject(new Error('Browser storage is unavailable.'));
        return;
      }
      const request = root.indexedDB.open('loop-recycler-workbench', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('lots', { keyPath: 'id' });
      request.onerror = () => reject(new Error('Browser storage could not be opened.'));
      request.onblocked = () => reject(new Error('Close other Loop tabs and reload to enable storage.'));
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
    });
  }

  function load(database) {
    return new Promise((resolve, reject) => {
      const request = database.transaction('lots', 'readonly').objectStore('lots').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('Saved lots could not be loaded.'));
    });
  }

  function save(database, lot, previousRevision) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction('lots', 'readwrite');
      const store = tx.objectStore('lots');
      let conflict;
      const existing = store.get(lot.id);
      existing.onsuccess = () => {
        const current = existing.result;
        if ((previousRevision === null && current) || (previousRevision !== null && current?.revision !== previousRevision)) {
          conflict = previousRevision === null
            ? 'Lot ' + lot.id + ' already exists.'
            : 'Another tab changed this lot. Reload the workbench before saving.';
          tx.abort();
          return;
        }
        if (previousRevision === null) {
          const count = store.count();
          count.onsuccess = () => {
            if (count.result >= 250) {
              conflict = 'This browser workspace supports up to 250 saved lots.';
              tx.abort();
              return;
            }
            store.add(lot);
          };
        } else {
          store.put(lot);
        }
      };
      tx.oncomplete = () => resolve(lot);
      tx.onabort = () => reject(new Error(conflict || 'The browser could not save the lot. Export the record before closing this tab.'));
    });
  }

  root.LoopRecyclerStore = Object.freeze({ open, load, save });
})(globalThis);
