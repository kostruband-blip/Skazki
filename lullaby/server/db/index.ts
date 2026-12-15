// server/db/index.ts — публичный экспорт БД-слоя (PR-02).
export { getDb, closeDb, withTransaction, query } from './pool';
