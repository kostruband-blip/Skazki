// Резолвер алиаса '@/*' для тестов Next.js route handlers вне контекста Next
// (скомпилированный роут в .test-dist требует '@/lib/...' → .test-dist/lib/...).
// Без новых зависимостей: подмена Module._resolveFilename только в тестовом процессе.
import Module from 'node:module';
import path from 'node:path';

const orig = (Module as unknown as { _resolveFilename: (r: string, ...a: unknown[]) => string })._resolveFilename;
(Module as unknown as { _resolveFilename: typeof orig })._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (typeof request === 'string' && request.startsWith('@/')) {
    request = path.join(__dirname, '..', request.slice(2));
  }
  return orig.call(this, request, ...rest);
};
export {};
