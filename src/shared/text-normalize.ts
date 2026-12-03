/** 所有文本解析入口共用的归一化：统一编码、标点、空白与噪声 */
export function normalizeInputText(input: string): string {
  return (input || '')
    .replace(/\uFEFF/g, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[“”‘’]/g, '"')
    .replace(/[—–─]/g, '-')
    .replace(/ +/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
