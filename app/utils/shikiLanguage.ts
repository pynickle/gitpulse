import type { LanguageRegistration } from 'shiki';
import type { BundledLanguage } from 'shiki/langs';

const registrations = new Map<string, Promise<LanguageRegistration[]>>();

export async function loadShikiLanguage(language: string): Promise<LanguageRegistration[]> {
  const bundle = await import('shiki/langs').catch(() => null);
  if (!bundle || !Object.hasOwn(bundle.bundledLanguages, language)) return [];

  const cached = registrations.get(language);
  if (cached) return cached;

  const pending = bundle.bundledLanguages[language as BundledLanguage]()
    .then((module) => [module.default ?? module].flat())
    .catch(() => {
      registrations.delete(language);
      return [];
    });
  registrations.set(language, pending);
  return pending;
}
