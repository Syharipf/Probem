export const validText = (text: string) =>
  !!text.trim() && new TextEncoder().encode(text.trim()).length <= 4096;
