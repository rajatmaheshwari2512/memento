export const wordsOf = (text: string): string[] =>
  text.toLowerCase().replace(/['’]s(?![\p{L}\p{N}])/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];

export const hasRun = (words: string[], run: string[]): boolean =>
  run.length > 0 && words.some((_, i) => run.every((w, j) => words[i + j] === w));
