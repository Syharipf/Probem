// Keep the existing newline-delimited storage. Ignore numbering from pasted lists.
export function stepLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+[.)]\s+(?=\S)/, ""));
}

export function numberedSteps(value: string) {
  return stepLines(value)
    .filter((line) => line.trim())
    .map((line, i) => `${i + 1}. ${line}`)
    .join("\n");
}
