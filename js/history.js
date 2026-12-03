/**
 * CALCORA — Calculation History Manager
 *
 * Manages calculation history persistence in localStorage, providing
 * safe serialization, item creation, individual deletion, and bulk clearing.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'calcora_history_v1';
  const MAX_ITEMS = 50;

  class HistoryManager {
    constructor(storageKey = STORAGE_KEY, maxItems = MAX_ITEMS) {
      this.storageKey = storageKey;
      this.maxItems = maxItems;
      this.items = this._load();
    }

    /**
     * Load history entries safely from localStorage.
     * @returns {Array<object>}
     */
    _load() {
      try {
        const raw = root.localStorage ? root.localStorage.getItem(this.storageKey) : null;
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
          (entry) =>
            entry &&
            typeof entry.id === 'string' &&
            typeof entry.expression === 'string' &&
            typeof entry.formattedResult === 'string' &&
            typeof entry.rawResult === 'string'
        );
      } catch (_err) {
        return [];
      }
    }

    /**
     * Persist current items array to localStorage.
     */
    _save() {
      try {
        if (root.localStorage) {
          root.localStorage.setItem(this.storageKey, JSON.stringify(this.items));
        }
      } catch (_err) {
        // Silently ignore quota or restricted-storage errors
      }
    }

    /**
     * Return a shallow copy of stored history items (newest first).
     * @returns {Array<object>}
     */
    getAll() {
      return [...this.items];
    }

    /**
     * Add a completed calculation to the top of history.
     * Deduplicates consecutive identical entries.
     * @param {{ expression: string, formattedResult: string, rawResult: string, angleMode: string }} entry
     * @returns {object}
     */
    add({ expression, formattedResult, rawResult, angleMode = 'DEG' }) {
      const latest = this.items[0];
      if (
        latest &&
        latest.expression === expression &&
        latest.rawResult === rawResult &&
        latest.angleMode === angleMode
      ) {
        return latest;
      }

      const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        expression,
        formattedResult,
        rawResult,
        angleMode,
        timestamp: Date.now(),
      };

      this.items.unshift(item);
      if (this.items.length > this.maxItems) {
        this.items = this.items.slice(0, this.maxItems);
      }

      this._save();
      return item;
    }

    /**
     * Remove a single calculation from history by ID.
     * @param {string} id
     * @returns {boolean}
     */
    remove(id) {
      const prevLength = this.items.length;
      this.items = this.items.filter((item) => item.id !== id);
      if (this.items.length !== prevLength) {
        this._save();
        return true;
      }
      return false;
    }

    /**
     * Clear all stored calculation history.
     */
    clear() {
      this.items = [];
      this._save();
    }
  }

  const api = { HistoryManager, STORAGE_KEY };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.CalcoraHistory = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
